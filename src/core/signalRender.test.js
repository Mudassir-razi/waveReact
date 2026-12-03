import { render } from "@testing-library/react";
import { AppConfigProvider } from "./config";
import WaveFormWindow, { getSVGString } from "./waveFormWindow";
import { expandDataLabels, expandWavePattern } from "./waveFormWindowManager";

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

function drawLive(signals) {
  return render(
    <AppConfigProvider>
      <WaveFormWindow signals={signals} anno={[]} mode="signal" state={0} />
    </AppConfigProvider>
  );
}

function draw(signals) {
  drawLive(signals);
  return getSVGString();
}

describe("signal rendering", () => {
  it("renders p/P high-first and n/N low-first", () => {
    for (const [wave, highFirst] of [["p", true], ["P", true], ["n", false], ["N", false]]) {
      const { container, unmount } = drawLive([{ name: "clock", wave, color: "o" }]);
      const trace = container.querySelector("#mainLayer path[stroke='#ffca7a']");
      const points = Array.from(trace.getAttribute("d").matchAll(/[ML]([\d.]+) ([\d.]+)/g), ([, x, y]) => [Number(x), Number(y)]);
      const midpoint = points.findIndex((point, i) => i > 0 && point[0] > points[0][0]);
      expect(points[midpoint][1] < points.at(-1)[1]).toBe(highFirst);
      unmount();
    }
  });

  it("adds small arrows only to explicit uppercase clock and level edges", () => {
    const upper = drawLive([{ name: "clock", wave: "P.N.H.L.10", color: "o" }]);
    const lower = drawLive([{ name: "clock", wave: "p.n.h.l.10", color: "o" }]);
    const trace = (view) => view.container.querySelector("#mainLayer path[stroke='#ffca7a']");
    const arrow = (view) => view.container.querySelector("#mainLayer path[stroke-linecap=round]");
    expect(trace(upper).getAttribute("d")).toEqual(trace(lower).getAttribute("d"));
    expect(arrow(upper).getAttribute("d").match(/M/g)).toHaveLength(4);
    expect(arrow(lower)).toBeNull();
  });

  it("points P up and N down, including where adjacent cycles share a level", () => {
    const { container } = drawLive([{ name: "clock", wave: "PNPN", color: "o" }]);
    const arrows = container.querySelector("#mainLayer path[stroke-linecap=round]").getAttribute("d");
    const directions = Array.from(arrows.matchAll(/M[-\d.]+ ([-\d.]+) L[-\d.]+ ([-\d.]+)/g),
      ([, tail, tip]) => Math.sign(Number(tip) - Number(tail)));
    expect(directions).toEqual([-1, 1, -1, 1]);
  });

  it("keeps comma pairs on one row and preserves explicitly marked legacy pairs", () => {
    const { container } = drawLive([
      { name: "plain label", wave: "h.l." },
      { name: "a,b", wave: "h.l." },
      { name: "c,", wave: "h.l." },
      { name: ",d", wave: "h.l." },
      { name: "old old_n", wave: "h.l. ~" },
    ]);
    const labels = [...container.querySelectorAll("svg:first-of-type > text")].map(({ textContent }) => textContent);
    expect(labels).toEqual(expect.arrayContaining(["plain label", "a", "b", "c", "d", "old", "old_n"]));
    expect(container.querySelectorAll('#mainLayer g[opacity="0.35"] path[stroke-dasharray="4 4"]')).toHaveLength(4);
  });

  it("shifts both traces by tenths of their scaled cycle width", () => {
    const { container } = drawLive([0, 2.5, 5, 10].map((phase) => ({
      name: "p,n", wave: "P.", scale: 2, phase, color: "o",
    })));
    const traces = container.querySelectorAll("#mainLayer path[stroke='#ffca7a']:not([stroke-linecap])");
    const starts = Array.from(traces, (trace) => Number(trace.getAttribute("d").match(/^M([\d.]+) /)[1]));
    expect(starts).toEqual([0.5, 0.5, 15.5, 15.5, 30.5, 30.5, 60.5, 60.5]);
  });

  // A bus used to be emitted only when the next state closed it, so the last
  // one in a wave was drawn hollow and lost its label.
  it("fills and labels a bus that ends the wave", () => {
    const markup = draw([{ name: "b", wave: "0.=.a.", data: "one,two" }]);

    expect(markup.match(/fill="#[0-9a-f]{8}"/g)).toHaveLength(2);
    expect(markup).toContain(">one<");
    expect(markup).toContain(">two<");
  });

  it("does not double up when the wave ends on a level", () => {
    const markup = draw([{ name: "b", wave: "0.=.a.0", data: "one,two" }]);

    expect(markup.match(/fill="#[0-9a-f]{8}"/g)).toHaveLength(2);
  });

  it("reads bus labels written as a list", () => {
    const markup = draw([{ name: "b", wave: "=.=.", data: ["A5", "3C"] }]);

    expect(markup).toContain(">A5<");
    expect(markup).toContain(">3C<");
  });

  it("renders a comma-separated counter through the waveform window", () => {
    const markup = draw([{ name: "count", wave: "(=.,10)", data: "ud(1,10)" }]);
    for (let value = 1; value <= 10; value++) expect(markup).toContain(`>${value}<`);
  });

  it("handles counter bases, legacy separators, prefixes, and literal labels", () => {
    expect(expandDataLabels(["begin", "0xUX(15,2)", "DO(8;2)", "ub(1,2,2)", "(A,3)", "end"]))
      .toEqual(["begin", "0xF", "0x10", "10", "7", "1", "11", "AAA", "end"]);
    expect(expandDataLabels("dd(-1,2,3),uc(3,1),uh(11,1),ud(0,0),last"))
      .toEqual(["-1", "-4", "3", "B", "last"]);
    expect(expandDataLabels("ux(-0xA;2;-2)")).toEqual(["-A", "-C"]);
  });

  it("leaves a malformed counter visible in the editor and caps enormous repeats", () => {
    expect(expandDataLabels("ud(1,word),tail")).toEqual(["ud(1,word)", "tail"]);
    expect(() => expandDataLabels("ud(1,word)", { strict: true })).toThrow(/Data counter/);
    expect(expandDataLabels("ud(1,1000000000)")).toHaveLength(10000);
    expect(expandWavePattern("(1,10000000)(0,10000000)")).toHaveLength(10000);
    expect(() => expandWavePattern("(1,10000000)", { strict: true })).toThrow(/Wave exceeds/);
  });

  it("paints a trace with the colour keyword", () => {
    const markup = draw([{ name: "b", wave: "1010", color: "o" }]);

    expect(markup).toContain('stroke="#ffca7a"');
  });

  // "1(0,900000000)" used to throw RangeError, and counts just under the
  // string limit hung the tab instead.
  it("caps a runaway repeat count instead of hanging", () => {
    expect(expandWavePattern("1(0,900000000)").length).toBeLessThan(20000);
    expect(expandWavePattern("p(.,10)")).toBe("p..........");
  });

  it("keeps every bus colour distinct from the background", () => {
    const markup = draw([
      { name: "b", wave: "=.a.b.c.o.y.g.r.v.m.0", data: "1,2,3,4,5,6,7,8,9,10" },
    ]);

    // "=" and "a" were named colours that the darkener could not read, and
    // both used to collapse to black.
    expect(markup).toContain("#cccccc50");
    expect(markup).toContain("#4d4d4d50");
    expect(markup).not.toContain("#00000050");
  });
});
