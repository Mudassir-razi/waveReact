const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const { test } = require("node:test");
const vm = require("node:vm");
const { JSDOM } = require("jsdom");

const docRoot = process.argv[2]
  ? path.resolve(process.argv[2])
  : path.resolve(__dirname, "../../Portable_Documentation");
const read = (file) => fs.readFileSync(path.join(docRoot, file), "utf8");
const fence = (kind, source, marker = "~~~") => [marker + kind, source, marker, ""].join("\n");
const delay = (ms = 0) => new Promise((resolve) => setTimeout(resolve, ms));

function openApp(t, source) {
  const { window } = new JSDOM(read("index.html"), {
    url: "https://docs.example.test/index.html",
    runScripts: "outside-only",
    pretendToBeVisual: true,
  });
  t.after(() => window.close());
  window.IntersectionObserver = class {
    observe() {}
    disconnect() {}
  };
  window.TextEncoder = TextEncoder;
  window.TextDecoder = TextDecoder;
  window.MessageChannel = class extends MessageChannel {
    constructor() {
      super();
      t.after(() => {
        this.port1.close();
        this.port2.close();
      });
    }
  };
  const setTimeout = window.setTimeout.bind(window);
  const clearTimeout = window.clearTimeout.bind(window);
  const timers = new Map();
  let clock = 0;
  let timerId = -1;
  window.setTimeout = (callback, ms, ...args) => {
    if (ms !== 5000) return setTimeout(callback, ms, ...args);
    timers.set(--timerId, { callback, at: clock + ms });
    return timerId;
  };
  window.clearTimeout = (id) => {
    if (!timers.delete(id)) clearTimeout(id);
  };
  function advance(ms) {
    clock += ms;
    for (const [id, timer] of timers) {
      if (timer.at > clock) continue;
      timers.delete(id);
      timer.callback();
    }
  }
  const renders = [];
  const replies = [];
  window.Worker = class Worker {
    constructor(url) {
      const resolve = (file) => new URL(file, window.location.href).pathname.slice(1);
      const context = vm.createContext({
        TextEncoder,
        TextDecoder,
        MessageChannel: window.MessageChannel,
        performance,
        console,
        importScripts(...files) {
          for (const file of files) vm.runInContext(read(resolve(file)), context);
        },
        postMessage: (data) => replies.push(() => this.onmessage({ data })),
      });
      context.self = context;
      vm.runInContext(read(resolve(url)), context);
      this.dispatch = context.onmessage;
    }

    postMessage(data) {
      renders.push(data);
      this.dispatch({ data });
    }
  };
  const flush = () => replies.splice(0).forEach((reply) => reply());
  window.showOpenFilePicker = async () => [{
    getFile: async () => ({ name: "integration.md", text: async () => source }),
  }];
  window.document.querySelector("#launch-dialog").close = () => {};

  let value = "";
  let onChange;
  let onScroll;
  let scrollTop = 0;
  let position = { lineNumber: 1, column: 1 };
  let textFocus = false;
  let height = 0;
  let viewport = 0;
  const model = {
    getValue: () => value,
    getPositionAt(offset) {
      const lines = value.slice(0, offset).split(/\r\n|\r|\n/);
      return { lineNumber: lines.length, column: lines.at(-1).length + 1 };
    },
    getOffsetAt: () => value.length,
  };
  const editor = {
    edit(rangeOffset, rangeLength, text) {
      value = value.slice(0, rangeOffset) + text + value.slice(rangeOffset + rangeLength);
      onChange({ changes: [{ rangeOffset, rangeLength, text }] });
    },
    setValue(text) { editor.edit(0, value.length, text); },
    getValue: model.getValue,
    getModel: () => model,
    onDidChangeModelContent: (callback) => { onChange = callback; },
    onDidScrollChange: (callback) => { onScroll = callback; },
    onDidLayoutChange() {},
    addCommand() {},
    getSelection: () => ({ getStartPosition: () => value.length }),
    executeEdits: (_source, edits) => { editor.edit(value.length, 0, edits[0].text); },
    setPosition: (next) => { position = next; },
    getPosition: () => position,
    layout() {},
    focus: () => { textFocus = true; },
    hasTextFocus: () => textFocus,
    getScrollHeight: () => height,
    getLayoutInfo: () => ({ height: viewport }),
    getTopForPosition: (line, _column) => 12 + (line - 1) * 22,
    getScrollTop: () => scrollTop,
    setScrollTop(next) {
      if (next === scrollTop) return;
      scrollTop = next;
      onScroll({ scrollTop, scrollTopChanged: true });
    },
    setGeometry(totalHeight, visibleHeight) {
      height = totalHeight;
      viewport = visibleHeight;
    },
  };
  window.monaco = {
    KeyMod: {}, KeyCode: {},
    editor: { create: () => editor, defineTheme() {}, setTheme() {}, ScrollType: { Immediate: 1 } },
  };
  window.require = (_modules, resolve) => resolve({});
  window.require.config = () => {};
  for (const script of window.document.querySelectorAll("script[src]")) {
    const file = new URL(script.src).pathname.slice(1);
    if (file !== "vendor/monaco/vs/loader.js") window.eval(read(file));
  }
  return { window, editor, advance, flush, renders };
}

const darkWaves = ".wave-diagram img[data-wave-theme=dark]";

function svgOf(window, image) {
  return new window.DOMParser().parseFromString(
    decodeURIComponent(image.src.split(",")[1]), "image/svg+xml"
  );
}

function checkMixedDocument(window, article) {
  const images = article.querySelectorAll(darkWaves);
  assert.equal(images.length, 2);
  const textOf = (image) => {
    const svg = svgOf(window, image);
    assert.equal(svg.documentElement.localName, "svg");
    assert.equal(svg.querySelector("script"), null);
    return svg.documentElement.textContent;
  };
  assert.match(textOf(images[0]), /count\[\[raw\]\]/);
  assert.match(textOf(images[0]), /ID-FID-10ID-11/);
  assert.match(textOf(images[1]), /DOWN.*107/);
  assert.deepEqual(
    Array.from(article.querySelectorAll(".signal-name"), (node) => node.textContent),
    ["clk", "valid", "data[0]"]
  );
  const verilog = [...article.querySelectorAll("code.language-verilog")]
    .find((code) => code.textContent.includes("module demo"));
  assert.ok(verilog?.querySelector("span"));
  assert.match(article.querySelector("code.language-text").textContent, /\[\[code\]\]/);
  assert.equal(article.querySelectorAll("details.diagram-verilog").length, 2);
  assert.equal(article.querySelectorAll("svg.blockio-diagram").length, 4);
  assert.equal(article.querySelectorAll(".diagram-error").length, 5);
  assert.match(article.textContent, /Unknown|unknown/);
  assert.match(article.textContent, /Row 1 \(bad\): Data counter/);
  assert.match(article.textContent, /invalid waveform or repeat syntax/);
  assert.match(article.textContent, /After the diagrams/);
  assert.equal(window.waveCodeExecuted, undefined);
}

test("mixed Markdown renders in view and preview, including malformed fences", async (t) => {
  const source = [
    "# RTL",
    "",
    "Use [[clk]][[valid]], keep the literal `[[inline]]`.",
    "",
    "| Signal | Use |", "|---|---|", "| [[data[0]]] | Bus |", "",
    fence("wave", '[ // relaxed JSON\n { name: "count[[raw]]", wave: "(=.,3)", data: "ID-ux(15,3)", },\n]'),
    fence("WAVE example", '[["DOWN", {}, { name: "oct", wave: "=.=.", data: "do(8;2)" }]]'),
    fence("block", "module cpu ([input clk], [output ready]); endmodule\ninitial begin cpu u_cpu; end"),
    fence("asm", "mode asm;\nmodule fsm ([input clk], [output done]); endmodule\ninitial begin state IDLE; end"),
    fence("circuit", "module inv ([input a], [output y]); not g1(y, a); endmodule"),
    fence("block", "initial begin missing instance; end"),
    fence("wave", '[{ name: "bad", wave: "=.", data: "ud(1,word)" }]'),
    fence("wave", '[{ name: "bad", wave: "(1,x)" }]'),
    fence("wave", '[{ name: "bad", wave: "1" },'),
    fence("wave", '(window.waveCodeExecuted = true, [])'),
    fence("verilog", "module demo;\n  logic clk;\nendmodule"),
    fence("text", "[[code]]"),
    "After the diagrams",
  ].join("\n");
  const { window, editor, advance, flush } = openApp(t, source);
  const { document } = window;
  await delay();
  document.querySelector("#launch-open").click();
  await delay();
  flush();
  const article = document.querySelector("#document-view");
  checkMixedDocument(window, article);

  const grid = article.querySelector(".blockio-grid-toggle");
  grid.click();
  assert.equal(grid.getAttribute("aria-pressed"), "true");
  assert.equal(grid.parentElement.querySelector("svg").getAttribute("data-blockio-grid"), "on");
  document.querySelector("#mode-toggle").click();
  flush();
  const preview = document.querySelector("#editor-preview");
  checkMixedDocument(window, preview);

  editor.setValue(fence("wave", '[{ name: "fixed", wave: "1" }]'));
  advance(5000);
  flush();
  assert.equal(preview.querySelectorAll(darkWaves).length, 1);
  assert.equal(preview.querySelector(".diagram-error"), null);

  document.querySelector('[data-insert="wave"]').click();
  advance(5000);
  flush();
  assert.match(editor.getValue(), /ud\(1,10\)/);
  assert.match(editor.getValue(), /```wave\n\[\n[\s\S]*?\n\],\n\[/);
  assert.equal(preview.querySelectorAll(darkWaves).length, 2);
  const inserted = svgOf(window, preview.querySelectorAll(darkWaves)[1]);
  assert.equal(inserted.querySelector(".annotation tspan[baseline-shift=sub]").textContent, "VALID");
});

test("wave fences show edge arrows, decimal phase and differential labels", async (t) => {
  const source = fence("wave", JSON.stringify([
    { name: "p,n", wave: "P.", scale: 2, phase: 2.5, color: "o" },
    { name: "only_primary,", wave: "10" },
    { name: ",only_complement", wave: "hn" },
    { name: "plain label", wave: "pn01" },
  ]));
  const { window, flush } = openApp(t, source);
  const { document } = window;
  await delay();
  document.querySelector("#launch-open").click();
  await delay();
  flush();

  for (const pane of ["#document-view", "#editor-preview"]) {
    if (pane === "#editor-preview") {
      document.querySelector("#mode-toggle").click();
      flush();
    }
    const svg = svgOf(window, document.querySelector(pane).querySelector(darkWaves));
    const labels = [...svg.querySelectorAll("svg > svg:first-of-type text")].map((node) => node.textContent);
    assert.deepEqual(labels, ["p", "n", "only_primary", "only_complement", "plain label"]);
    const dotted = svg.querySelectorAll('#mainLayer g[opacity="0.35"] path[stroke-dasharray="4 4"]');
    assert.equal(dotted.length, 3);
    assert.match(dotted[0].getAttribute("d"), /^M15\.5 /);
    const arrows = svg.querySelectorAll('#mainLayer path[stroke-linecap="round"]');
    assert.equal(arrows.length, 2);
    for (const arrow of arrows) assert.equal(arrow.getAttribute("d").match(/M/g).length, 1);
  }
});

test("comma-separated lists render static straight annotations at their WaveReact coordinates", async (t) => {
  const signals = '[{ name: "clk", wave: "p..." }]';
  const source = [
    fence("wave", `${signals}, // timing annotations
    [
      { text: "t_VALID", start: 1.5, end: 7, head: 30, foot: 95 },
      { text: "setup", start: 0, end: 2, head: 19, foot: 49 },
    ],`),
    fence("wave", `${signals}, [{ text: "bad", start: 1, end: 2, head: "35", foot: 55 }]`),
    fence("wave", `${signals}, [{ type: "curved", text: "curve", x1: 0, y1: 1, x2: 2, y2: 3 }]`),
    fence("wave", `${signals}, []`),
    fence("wave", `${signals}, [], []`),
    fence("wave", `${signals}, {}`),
    fence("wave", `${signals}\n[]`),
    fence("wave", `{ waveform: ${signals},
      annotation: [{ text: "legacy", start: 1, end: 2, head: 20, foot: 48 }]
    }`),
  ].join("\n");
  const { window, flush } = openApp(t, source);
  const { document } = window;
  await delay();
  document.querySelector("#launch-open").click();
  await delay();
  flush();

  for (const [root, theme, stroke] of [
    ["#document-view", "dark", "#6b9fd4"],
    ["#editor-preview", "light", "#2563eb"],
  ]) {
    if (root === "#editor-preview") {
      document.querySelector("#mode-toggle").click();
      document.querySelector("#theme-toggle").click();
      flush();
    }
    const pane = document.querySelector(root);
    const images = pane.querySelectorAll(`img[data-wave-theme=${theme}]`);
    assert.equal(images.length, 3);
    const svg = svgOf(window, images[0]);
    assert.equal(svg.documentElement.localName, "svg");
    assert.ok(Number(svg.querySelector("#mainLayer").getAttribute("width")) > 210);
    assert.ok(Number(svg.querySelector("#mainLayer").getAttribute("height")) > 95);
    const timing = svg.querySelector("#timing-annotations");
    const annotations = timing.querySelectorAll(".annotation");
    assert.equal(annotations.length, 2);
    assert.equal(timing.querySelector("rect, foreignObject, [onclick]"), null);
    assert.equal(timing.hasAttribute("tabindex"), false);
    assert.equal(annotations[0].querySelector("tspan[baseline-shift=sub]").textContent, "VALID");
    assert.equal(annotations[1].querySelector("text").textContent, "setup");
    const [left, right, bar] = annotations[0].querySelectorAll("line");
    assert.equal(left.getAttribute("x1"), "45");
    assert.equal(right.getAttribute("x1"), "210");
    assert.equal(bar.getAttribute("y1"), "30");
    assert.equal(left.getAttribute("y2"), "95");
    assert.equal(bar.getAttribute("stroke"), stroke);
    assert.match(pane.textContent, /annotation\[0\]\.head must be a number/);
    assert.match(pane.textContent, /use a straight timing annotation/);
    assert.match(pane.textContent, /Provide a signal list and optionally an annotation list separated by a comma/);
    assert.match(pane.textContent, /The second list must contain the timing annotations/);
    assert.match(pane.textContent, /JSON5: invalid character/);
    assert.equal(svgOf(window, images[1]).querySelector(".annotation"), null);
    assert.equal(svgOf(window, images[2]).querySelector(".annotation text").textContent, "legacy");
  }
});

test("preview samples changed text every five seconds and keeps both panes on the same source block", async (t) => {
  const source = "# Title\r\n\r\nA short paragraph.\r\n\r\n## Target\r\n\r\nText near the edit.\r\n\r\n## Later\r\n";
  const { window, editor, advance, flush, renders } = openApp(t, source);
  const { document } = window;
  await delay();
  document.querySelector("#launch-open").click();
  await delay();
  flush();
  editor.setGeometry(1600, 300);
  const preview = document.querySelector("#editor-preview");
  Object.defineProperties(preview, {
    scrollHeight: { value: 3000 },
    clientHeight: { value: 300 },
  });
  const previewOffsets = { "#preview-title": 12, "#preview-target": 900, "#preview-later": 1750 };
  window.HTMLElement.prototype.getBoundingClientRect = function position() {
    const offset = Object.entries(previewOffsets).find(([selector]) => this.matches(selector))?.[1];
    return { top: offset === undefined ? 0 : offset - preview.scrollTop };
  };
  document.querySelector("#mode-toggle").click();
  flush();
  const heading = preview.querySelector("#preview-target");
  assert.ok(heading);

  editor.setScrollTop(editor.getTopForPosition(5, 1) - 12);
  await delay(25);
  assert.equal(preview.scrollTop, previewOffsets["#preview-target"] - 12);
  preview.scrollTop = previewOffsets["#preview-later"] - 12;
  preview.dispatchEvent(new window.Event("scroll"));
  await delay(25);
  assert.equal(editor.getScrollTop(), editor.getTopForPosition(9, 1) - 12);
  editor.setScrollTop(editor.getTopForPosition(5, 1) - 12);
  await delay(25);

  const baselineRenders = renders.length;
  advance(5000);
  assert.equal(renders.length, baselineRenders);
  assert.equal(preview.querySelector("#preview-target"), heading);

  const offset = source.indexOf("Text near");
  editor.edit(offset, 0, "Draft ");
  advance(4999);
  assert.equal(renders.length, baselineRenders);
  assert.doesNotMatch(preview.textContent, /Draft/);
  editor.edit(offset, "Draft ".length, "Latest ");
  advance(1);
  assert.match(renders.at(-1).source, /Latest/);
  assert.equal(preview.querySelector("#preview-target"), heading);
  flush();
  assert.match(preview.textContent, /Latest/);
  assert.equal(preview.scrollTop, previewOffsets["#preview-target"] - 12);
  assert.equal(editor.getScrollTop(), editor.getTopForPosition(5, 1) - 12);
  assert.equal(editor.hasTextFocus(), true);

  const finalHeading = preview.querySelector("#preview-target");
  editor.edit(offset, 0, "Undo me ");
  editor.edit(offset, "Undo me ".length, "");
  advance(5000);
  flush();
  assert.equal(renders.length, baselineRenders + 1);
  assert.equal(preview.querySelector("#preview-target"), finalHeading);

  editor.edit(offset, 0, "First sample ");
  advance(5000);
  editor.edit(offset, "First sample ".length, "Newer sample ");
  advance(5000);
  assert.match(renders.at(-1).source, /First sample/);
  flush();
  assert.doesNotMatch(preview.textContent, /First sample/);
  assert.match(renders.at(-1).source, /Newer sample/);
  flush();
  assert.match(preview.textContent, /Newer sample/);
  assert.equal(editor.getScrollTop(), editor.getTopForPosition(5, 1) - 12);
});

test("document and editor preview switch waveform palettes without rendering again", async (t) => {
  const { window, flush, renders } = openApp(t, "# Timing\n\n" + fence("wave", '[{ name: "clk", wave: "1" }]'));
  const { document } = window;
  const style = document.createElement("style");
  style.textContent = read("styles.css");
  document.head.append(style);
  await delay();
  document.querySelector("#launch-open").click();
  await delay();
  flush();
  for (const mode of ["view", "edit"]) {
    if (mode === "edit") {
      document.querySelector("#mode-toggle").click();
      flush();
    }
    const root = document.querySelector(mode === "view" ? "#document-view" : "#editor-preview");
    const dark = root.querySelector(darkWaves);
    const light = root.querySelector(".wave-diagram img[data-wave-theme=light]");
    assert.match(decodeURIComponent(dark.src), /fill="#111111"/);
    assert.match(decodeURIComponent(light.src), /fill="#ffffff"/);
    assert.notEqual(window.getComputedStyle(dark).display, "none");
    assert.equal(window.getComputedStyle(light).display, "none");
    const before = renders.length;
    document.querySelector("#theme-toggle").click();
    assert.equal(document.documentElement.dataset.theme, "light");
    assert.equal(window.getComputedStyle(dark).display, "none");
    assert.notEqual(window.getComputedStyle(light).display, "none");
    assert.equal(renders.length, before);
    document.querySelector("#theme-toggle").click();
  }
});

test("the offline cache installs and serves the same waveform bundle referenced by the page", async () => {
  const origin = "https://docs.example.test";
  const handlers = {};
  const responses = new Map();
  const cache = {
    addAll(files) {
      for (const file of files) {
        responses.set(new URL(file, origin).href, read(file === "./" ? "index.html" : file.split("?")[0]));
      }
    },
  };
  const dom = new JSDOM(read("index.html"), { url: origin });
  const script = dom.window.document.querySelector('script[src*="wavereact"]');
  const bundle = script.src;
  const markdown = dom.window.document.querySelector('script[src*="markdown-renderer"]').src;
  const workerPath = read("app.js").match(/new Worker\("([^"]+)"\)/)[1];
  const worker = new URL(workerPath, origin).href;
  dom.window.close();
  vm.runInNewContext(read("service-worker.js"), {
    self: {
      addEventListener: (event, listener) => { handlers[event] = listener; },
      skipWaiting() {},
    },
    caches: {
      open: async () => cache,
      match: async (request) => responses.get(request.url),
    },
    fetch: async () => { throw new Error("Offline"); },
  });
  let installed;
  handlers.install({ waitUntil: (promise) => { installed = promise; } });
  await installed;
  let response;
  handlers.fetch({
    request: { url: bundle, method: "GET" },
    respondWith: (promise) => { response = promise; },
  });
  assert.equal(await response, read("vendor/wavereact.js"));
  assert.equal(responses.get(worker), read("preview-worker.js"));
  assert.equal(responses.get(markdown), read("markdown-renderer.js"));
  assert.ok(read("preview-worker.js").includes(new URL(bundle).pathname.slice(1) + new URL(bundle).search));
});
