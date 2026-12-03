import { renderToStaticMarkup } from "react-dom/server";
import JSON5 from "json5";
import SignalNameDiv from "../comp/signalNameDiv";
import { AppConfigProvider, DEFAULT_CONFIG } from "./config";
import { TimeRuler } from "./grid";
import { checkError, flattenSignals } from "./parser";
import SignalWindow from "./signal";
import { DIAGRAM_MARGIN, getCanvasFill, mapAnnotationY, pixelsToWindowY } from "./waveGeometry";
import {
  getHierarchy,
  getMaxLevel,
  getMaxWaveLength,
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

function readTimingAnnotations(list, rowCount) {
  if (!Array.isArray(list)) throw new Error("The second list must contain the timing annotations");

  const { dx, dy, offsetY } = DEFAULT_CONFIG;
  const maxY = (MAX_ROWS + 1) * (dy + offsetY);
  let lastCycle = 0;
  let bottom = 0;
  let breakTargets = 0;
  function coordinate(item, key, path, limit, required = true) {
    const value = item[key];
    if (!required && value === undefined) return;
    if (!Number.isFinite(value)) throw new Error(`${path}.${key} must be a number`);
    if (Math.abs(value) > limit) throw new Error(`${path} extends beyond the maximum waveform size`);
    return value;
  }
  const annotations = list.map((item, index) => {
    const path = `annotation[${index}]`;
    if (!item || typeof item !== "object" || Array.isArray(item)) {
      throw new Error(`${path} must be an object`);
    }
    if (typeof item.global === "boolean") {
      const { global, signalIndex } = item;
      if (!Number.isInteger(signalIndex) || signalIndex < 0 || signalIndex >= MAX_ROWS) {
        throw new Error(`${path}.signalIndex must be a valid row index`);
      }
      const timeStamp = coordinate(item, "timeStamp", path, MAX_WAVE_LENGTH);
      breakTargets += global ? rowCount : 1;
      if (breakTargets > MAX_SEGMENTS) throw new Error("The waveform has too many breaks.");
      lastCycle = Math.max(lastCycle, timeStamp);
      bottom = Math.max(bottom, (signalIndex + 1) * (dy + offsetY) + 8);
      return { signalIndex, timeStamp, global };
    }
    const { text, start, end, head, foot } = item;
    if (typeof text !== "string") throw new Error(`${path}.text must be quoted text`);
    if (item.type === "curved") {
      const curve = { type: "curved", text };
      for (const key of ["x1", "x2", "cx", "h1x", "h2x"]) {
        const x = coordinate(item, key, path, MAX_WAVE_LENGTH * dx, key === "x1" || key === "x2");
        if (x !== undefined) {
          curve[key] = x;
          lastCycle = Math.max(lastCycle, x / dx);
        }
      }
      for (const key of ["y1", "y2", "cy", "h1y", "h2y"]) {
        const y = coordinate(item, key, path, maxY, key === "y1" || key === "y2");
        if (y !== undefined) {
          curve[key] = y;
          bottom = Math.max(bottom, y + 24);
        }
      }
      const bend = coordinate(item, "bend", path, maxY, false);
      if (bend !== undefined) curve.bend = bend;
      return mapAnnotationY(curve, y => pixelsToWindowY(y, DEFAULT_CONFIG));
    }
    coordinate(item, "start", path, MAX_WAVE_LENGTH);
    coordinate(item, "end", path, MAX_WAVE_LENGTH);
    coordinate(item, "head", path, maxY);
    coordinate(item, "foot", path, maxY);
    lastCycle = Math.max(lastCycle, start, end);
    bottom = Math.max(bottom, head, foot);
    // Existing DocIO wave fences specify vertical positions in SVG pixels.
    return {
      text, start, end,
      head: pixelsToWindowY(head, DEFAULT_CONFIG),
      foot: pixelsToWindowY(foot, DEFAULT_CONFIG),
    };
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
  let maxWaveLength = getMaxWaveLength(standard);
  const totalSegments = standard.reduce((total, row) =>
    total + (row.wave?.length ?? 0) * (row.differential ? 2 : 1), 0);
  if (maxWaveLength > MAX_WAVE_LENGTH || totalSegments > MAX_SEGMENTS) {
    throw new Error("The waveform is too large. Reduce the number of cycles or the scale.");
  }

  const hierarchy = getHierarchy(signals);
  const { dx, dy, offsetY, indentPerLevel, rulerHeight } = DEFAULT_CONFIG;
  const { annotations, lastCycle, bottom } = readTimingAnnotations(annotation, standard.length);
  maxWaveLength = Math.max(maxWaveLength, Math.ceil(lastCycle));
  const nameWidth = (getMaxLevel() + 1) * indentPerLevel + Math.ceil(getMaxNameLength() * 8.5);
  const height = Math.max((standard.length + 1) * (dy + offsetY), Math.ceil(bottom) + 8);
  const traceWidth = (maxWaveLength + 2) * dx;
  const width = nameWidth + traceWidth + DIAGRAM_MARGIN.left;
  const fullHeight = height + rulerHeight;
  const svgHeight = fullHeight + DIAGRAM_MARGIN.top;
  return renderToStaticMarkup(
    <AppConfigProvider initialConfig={{ ...DEFAULT_CONFIG, darkMode }}>
      <svg xmlns="http://www.w3.org/2000/svg" width={width} height={svgHeight}
        viewBox={`0 0 ${width} ${svgHeight}`}>
        <rect width={width} height={svgHeight} fill={getCanvasFill(darkMode)} />
        <g transform={`translate(${DIAGRAM_MARGIN.left}, ${DIAGRAM_MARGIN.top})`}>
          <SignalNameDiv pos={{ x: 0, y: 0 }} labelOffset={rulerHeight} signalNames={getSignalNames()}
            hierarchy={hierarchy} height={fullHeight} width={nameWidth} />
          <g transform={`translate(${nameWidth}, 0)`}>
            <TimeRuler maxWaveLength={maxWaveLength} />
            <SignalWindow pos={{ x: 0, y: rulerHeight }} signals={standard} anno={annotations} maxWaveLength={maxWaveLength}
              height={height} width={traceWidth} />
          </g>
        </g>
      </svg>
    </AppConfigProvider>
  );
}
