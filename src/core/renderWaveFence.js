import { renderToStaticMarkup } from "react-dom/server";
import JSON5 from "json5";
import SignalNameDiv from "../comp/signalNameDiv";
import { AppConfigProvider, DEFAULT_CONFIG } from "./config";
import { TimeRuler } from "./grid";
import { checkError, flattenSignals } from "./parser";
import SignalWindow from "./signal";
import { getCanvasFill } from "./waveGeometry";
import {
  getHierarchy,
  getMaxLevel,
  getMaxNameLength,
  getSignalNames,
  MAX_WAVE_LENGTH,
  standardizeSignal,
} from "./waveFormWindowManager";

const MAX_SOURCE_LENGTH = 100000;
const MAX_ROWS = 250;
const MAX_SEGMENTS = 100000;
const WAVE_SYNTAX = /^(?:[01pnhlzb.=acoygrvmx]|\([01pnhlzb.=acoygrvmx]+,\s*\d+\))*(?:[ \t]+~)?[ \t]*$/i;
const DECIMAL = /^[+-]?(?:\d+(?:\.\d*)?|\.\d+)(?:e[+-]?\d+)?$/i;

function readTimingAnnotations(list) {
  if (!Array.isArray(list)) throw new Error("The second list must contain the timing annotations");

  const { dy, offsetY } = DEFAULT_CONFIG;
  const maxY = (MAX_ROWS + 1) * (dy + offsetY);
  let lastCycle = 0;
  let bottom = 0;
  const annotations = list.map((item, index) => {
    const path = `annotation[${index}]`;
    if (!item || typeof item !== "object" || Array.isArray(item)) {
      throw new Error(`${path} must be an object`);
    }
    if (item.type === "curved" || typeof item.global === "boolean") {
      throw new Error(`${path}: use a straight timing annotation`);
    }
    const { text, start, end, head, foot } = item;
    if (typeof text !== "string") throw new Error(`${path}.text must be quoted text`);
    for (const [key, value] of Object.entries({ start, end, head, foot })) {
      if (!Number.isFinite(value)) throw new Error(`${path}.${key} must be a number`);
    }
    if (Math.max(Math.abs(start), Math.abs(end)) > MAX_WAVE_LENGTH
      || Math.max(Math.abs(head), Math.abs(foot)) > maxY) {
      throw new Error(`${path} extends beyond the maximum waveform size`);
    }
    lastCycle = Math.max(lastCycle, start, end);
    bottom = Math.max(bottom, head, foot);
    return { text, start, end, head, foot };
  });
  return { annotations, lastCycle, bottom };
}

/** Renders a signal list and an optional annotation list as a standalone SVG image. */
export function render(source, { darkMode = DEFAULT_CONFIG.darkMode } = {}) {
  if (source.length > MAX_SOURCE_LENGTH) throw new Error("Wave source is too long");
  const lists = JSON5.parse(`[${source}\n]`);
  let [signals, annotation = []] = lists;
  // Keep documents written with the earlier tab-object syntax readable.
  if (lists.length === 1 && Array.isArray(signals?.waveform)) {
    ({ waveform: signals, annotation = [] } = signals);
  }
  if (lists.length > 2 || !Array.isArray(signals)) {
    throw new Error("Provide a signal list and optionally an annotation list separated by a comma");
  }
  checkError(signals);
  const rows = flattenSignals(signals);
  if (!rows.some((row) => "name" in row)) throw new Error("Add at least one signal to the wave");
  if (rows.length > MAX_ROWS) throw new Error(`A wave can contain at most ${MAX_ROWS} rows`);

  rows.forEach((row, index) => {
    if (row.wave !== undefined && !WAVE_SYNTAX.test(row.wave)) {
      throw new Error(`Row ${index + 1} (${row.name}): invalid waveform or repeat syntax`);
    }
    for (const key of ["scale", "width", "phase"]) {
      const value = row[key];
      if (value === undefined || value === "") continue;
      if (!["number", "string"].includes(typeof value) || !DECIMAL.test(String(value).trim())
        || !Number.isFinite(Number(value)) || (key !== "phase" && Number(value) <= 0)) {
        throw new Error(`Row ${index + 1} (${row.name}): invalid "${key}"`);
      }
    }
  });

  const standard = standardizeSignal(rows, { strict: true });
  let maxWaveLength = 0;
  let totalSegments = 0;
  for (const row of standard) {
    if (!row.wave) continue;
    const segments = row.wave.trim().replace(/\s+~$/, "").length;
    totalSegments += segments;
    maxWaveLength = Math.max(maxWaveLength, Math.ceil(segments * Number(row.scale)));
  }
  if (maxWaveLength > MAX_WAVE_LENGTH || totalSegments > MAX_SEGMENTS) {
    throw new Error("The waveform is too large. Reduce the number of cycles or the scale.");
  }

  const hierarchy = getHierarchy(signals);
  const { dx, dy, offsetY, indentPerLevel, rulerHeight } = DEFAULT_CONFIG;
  const { annotations, lastCycle, bottom } = readTimingAnnotations(annotation);
  maxWaveLength = Math.max(maxWaveLength, Math.ceil(lastCycle));
  const nameWidth = (getMaxLevel() + 1) * indentPerLevel + Math.ceil(getMaxNameLength() * 8.5);
  const height = Math.max((standard.length + 1) * (dy + offsetY), Math.ceil(bottom) + 8);
  const traceWidth = (maxWaveLength + 2) * dx;
  const width = nameWidth + traceWidth;
  const fullHeight = height + rulerHeight;
  return renderToStaticMarkup(
    <AppConfigProvider initialConfig={{ ...DEFAULT_CONFIG, darkMode }}>
      <svg xmlns="http://www.w3.org/2000/svg" width={width} height={fullHeight}
        viewBox={`0 0 ${width} ${fullHeight}`}>
        <rect width={width} height={fullHeight} fill={getCanvasFill(darkMode)} />
        <SignalNameDiv pos={{ x: 0, y: 0 }} labelOffset={rulerHeight} signalNames={getSignalNames()}
          hierarchy={hierarchy} height={fullHeight} width={nameWidth} />
        <g transform={`translate(${nameWidth}, 0)`}>
          <TimeRuler maxWaveLength={maxWaveLength} />
          <SignalWindow pos={{ x: 0, y: rulerHeight }} signals={standard} anno={annotations} maxWaveLength={maxWaveLength}
            height={height} width={traceWidth} />
        </g>
      </svg>
    </AppConfigProvider>
  );
}
