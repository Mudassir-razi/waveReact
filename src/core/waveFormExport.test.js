import { fireEvent, render } from "@testing-library/react";
import { AppConfigProvider, DEFAULT_CONFIG } from "./config";
import WaveFormWindow, { getSVG, getSVGString } from "./waveFormWindow";
import { combineAndSaveSVG } from "./fileSys";
import { serializeSvg } from "./svgOptimizer";
import { formatDockioWaveCode } from "./dockioWaveCode";
import JSON5 from "json5";

// Browser APIs the components use that jsdom does not provide.
beforeAll(() => {
  global.ResizeObserver = class {
    observe() {}
    unobserve() {}
    disconnect() {}
  };
  if (!global.structuredClone) {
    global.structuredClone = (value) => JSON.parse(JSON.stringify(value));
  }
});

const DIAGRAM = [
  { name: "clk", wave: "p" + ".".repeat(39) },
  { name: "reset", wave: "10" + ".".repeat(38) },
  { name: "enable", wave: "0.1...0.1...0.1...0.1...0.1...0.1...0.1." },
  {
    name: "addr",
    wave: "x.3.4.5.3.4.5.3.4.5.3.4.5.3.4.5.3.4.5.x.".replace(/[345]/g, "="),
    data: "A0,A1,A2,A3,A4,A5,A6,A7,A8,A9,A10,A11,A12,A13,A14,A15,A16,A17",
  },
  [
    "core",
    { name: "state", wave: "0.1.0.1.0.1.0.1.0.1.0.1.0.1.0.1.0.1.0.1." },
    { name: "valid", wave: "01.0.1..0...1....0.1.0.1.0.1.0.1.0.1.0.1" },
    { name: "hiz", wave: "z1z0z1z0z1z0z1z0z1z0z1z0z1z0z1z0z1z0z1z0" },
  ],
];

const ANNOTATIONS = [
  { text: "t_su", start: 2, end: 6, head: 0, foot: 3 },
  { type: "curved", text: "cause", x1: 100, y1: 2.5, x2: 300, y2: 4 },
  { signalIndex: 2, timeStamp: 20, global: false },
];

function renderDiagram(anno = [], initialConfig = DEFAULT_CONFIG, windowProps = {}) {
  return render(
    <AppConfigProvider initialConfig={initialConfig}>
      <WaveFormWindow signals={DIAGRAM} anno={anno} mode="signal" state={0} {...windowProps} />
    </AppConfigProvider>
  );
}

describe("waveform SVG export", () => {
  it("copies both source lists and converts annotations to dockIO's viewport coordinates", () => {
    const copy = formatDockioWaveCode(DIAGRAM, ANNOTATIONS, 60);
    const [opening, ...lines] = copy.split("\n");
    expect(opening).toBe("```wave");
    expect(lines.pop()).toBe("```");
    const compactRows = lines.filter(line => /^\s*\{"name":/.test(line));
    expect(compactRows).toHaveLength(7);
    expect(compactRows.every(line => /\},?$/.test(line))).toBe(true);
    expect(lines).toContain('  ["core",');
    const [signals, annotations] = JSON5.parse(`[${lines.join("\n")}]`);
    expect(signals).toEqual(DIAGRAM);
    expect(annotations).toEqual([
      { ...ANNOTATIONS[0], foot: 79 },
      { ...ANNOTATIONS[1], x1: 50, y1: 63, x2: 150, y2: 111 },
      ANNOTATIONS[2],
    ]);
    expect(ANNOTATIONS[1].x1).toBe(100);
  });

  it("adds padding outside the live and exported coordinate spaces", () => {
    const { container } = renderDiagram(ANNOTATIONS);
    expect(getComputedStyle(container.firstElementChild).paddingLeft).toBe("12px");
    expect(getComputedStyle(container.firstElementChild).paddingTop).toBe("10px");
    expect(container.querySelector("#mainLayer").getAttribute("viewBox")).toMatch(/^0 0 /);
    expect(getSVG().children[1].getAttribute("transform")).toBe("translate(12, 10)");
    expect(container.querySelector(".annotation line").getAttribute("x1")).toBe("60");
  });

  it("produces a much smaller document than the raw layer merge", () => {
    renderDiagram();

    const raw = serializeSvg(
      combineAndSaveSVG(
        document.getElementById("mainLayer"),
        document.querySelectorAll("svg")[1],
        document.querySelectorAll("svg")[0],
        true
      )
    );
    const optimized = getSVGString();

    expect(optimized.length).toBeGreaterThan(0);
    expect(optimized.length).toBeLessThan(raw.length * 0.4);

    // Reported so the ratio is visible when the suite runs.
    console.log(
      `SVG export: ${raw.length} -> ${optimized.length} bytes ` +
        `(${(100 - (optimized.length / raw.length) * 100).toFixed(1)}% smaller)`
    );
  });

  it("keeps every signal and label in the optimized document", () => {
    renderDiagram();
    const optimized = getSVGString();

    for (const name of ["clk", "reset", "enable", "addr", "state", "valid", "hiz"]) {
      expect(optimized).toContain(`>${name}<`);
    }
    for (const label of ["A0", "A17"]) {
      expect(optimized).toContain(`>${label}<`);
    }
    // Ruler labels, every fifth cycle by default.
    expect(optimized).toContain(">40<");
    expect(optimized).not.toContain(">39<");
  });

  it("carries no interaction-only markup into the export", () => {
    renderDiagram();
    const optimized = getSVGString();

    expect(optimized).not.toContain("cursor-preview");
    expect(optimized).not.toContain("pointer-events");
    expect(optimized).not.toContain("class=");
    expect(optimized).not.toContain("tabindex");
    expect(optimized).not.toContain("user-select");
  });

  it("keeps annotations and break glyphs while dropping their hit targets", () => {
    renderDiagram(ANNOTATIONS);
    const svg = getSVG();
    const markup = getSVGString();

    // "t_su" is drawn as a base plus a subscript tspan.
    expect(markup).toContain(">t</tspan>");
    expect(markup).toContain('baseline-shift="sub">su</tspan>');
    expect(markup).toContain(">cause<");
    // The curved annotation keeps its cubic.
    expect(markup).toMatch(/<path d="M100 63[cC]/);
    // Break masks paint the canvas colour over the trace and must survive.
    expect(svg.querySelectorAll("rect").length).toBeGreaterThan(1);
    // The transparent rects and circles that exist only to be clicked must not.
    expect(markup).not.toContain("transparent");
  });

  it("aligns annotation positions with signal ceilings at different row heights", () => {
    const { container } = renderDiagram(ANNOTATIONS, { ...DEFAULT_CONFIG, dy: 30, offsetY: 20 });
    const [left] = container.querySelectorAll(".annotation line");
    const curve = container.querySelector(".curved-annotation path");

    expect(left).toHaveAttribute("y1", "0");
    expect(left).toHaveAttribute("y2", "115");
    expect(curve.getAttribute("d")).toMatch(/^M 100 90 C /);
  });

  it("moves straight and curved annotations in tenths of a row with Shift", () => {
    const onAnnotationUpdate = jest.fn();
    const { container } = renderDiagram(ANNOTATIONS, DEFAULT_CONFIG, {
      mode: "annotation", annotationMode: "edit", onAnnotationUpdate,
    });
    const straight = container.querySelector("#timing-annotations");
    const curved = container.querySelector("#curved-annotations");

    fireEvent.click(straight.querySelector(".annotation line"));
    fireEvent.keyDown(straight, { key: "ArrowDown", shiftKey: true });
    expect(onAnnotationUpdate).toHaveBeenNthCalledWith(1, 0, { ...ANNOTATIONS[0], head: 0.1, foot: 3.1 });

    fireEvent.click(curved.querySelector(".curved-annotation path"));
    fireEvent.keyDown(curved, { key: "ArrowUp", shiftKey: true });
    expect(onAnnotationUpdate).toHaveBeenNthCalledWith(2, 1, { ...ANNOTATIONS[1], y1: 2.4, y2: 3.9 });
  });

  it("still declares a viewBox that matches its size", () => {
    renderDiagram();
    const svg = getSVG();

    expect(svg.getAttribute("viewBox")).toBe(
      `0 0 ${svg.getAttribute("width")} ${svg.getAttribute("height")}`
    );
  });
});
