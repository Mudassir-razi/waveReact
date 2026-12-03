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
    if (ms !== 250) return setTimeout(callback, ms, ...args);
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
  assert.match(article.querySelector("code.language-block").textContent, /module cpu/);
  assert.match(article.querySelector("code.language-asm").textContent, /state IDLE/);
  assert.match(article.querySelector("code.language-circuit").textContent, /not g1/);
  assert.equal(article.querySelectorAll(".diagram-error").length, 4);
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
    "** bold with spaces **, **trailing only **, ** leading only**, **tight**, and ** `**` **.",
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

  document.querySelector("#mode-toggle").click();
  flush();
  const preview = document.querySelector("#editor-preview");
  checkMixedDocument(window, preview);
  for (const pane of [article, preview]) {
    assert.deepEqual(Array.from(pane.querySelectorAll("strong"), (node) => node.textContent), [
      " bold with spaces ", "trailing only ", " leading only", "tight", " ** ",
    ]);
    assert.equal(pane.querySelector("strong code").textContent, "**");
  }
  assert.deepEqual(Array.from(document.querySelectorAll("#helper-banner .helper-button"), (node) => node.textContent), [
    "Code block", "Tree", "SVG diagram", "Block", "Draw", "Wave", "Table",
  ]);

  editor.setValue(fence("wave", '[{ name: "fixed", wave: "1" }]'));
  flush();
  assert.equal(preview.querySelectorAll(darkWaves).length, 1);
  assert.equal(preview.querySelector(".diagram-error"), null);

  document.querySelector('[data-insert="wave"]').click();
  advance(250);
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
    const labels = [...svg.querySelectorAll("svg > g > svg:first-of-type text")].map((node) => node.textContent);
    assert.deepEqual(labels, ["p", "n", "only_primary", "only_complement", "plain label"]);
    const dotted = svg.querySelectorAll('#mainLayer g[opacity="0.35"] path[stroke-dasharray="4 4"]');
    assert.equal(dotted.length, 3);
    assert.match(dotted[0].getAttribute("d"), /^M15\.5 /);
    const arrows = svg.querySelectorAll('#mainLayer path[stroke-linecap="round"]');
    assert.equal(arrows.length, 2);
    for (const arrow of arrows) assert.equal(arrow.getAttribute("d").match(/M/g).length, 1);
  }
});

function chooseTheme(window, value) {
  const picker = window.document.querySelector("#theme-select");
  picker.value = value;
  picker.dispatchEvent(new window.Event("change"));
}

test("comma-separated lists render static straight annotations at their WaveReact coordinates", async (t) => {
  const signals = '[{ name: "clk", wave: "p..." }]';
  const source = [
    fence("wave", `${signals}, // timing annotations
    [
      { text: "t_VALID", start: 1.5, end: 7, head: 30, foot: 95 },
      { text: "setup", start: 0, end: 2, head: 19, foot: 49 },
    ],`),
    fence("wave", `${signals}, [{ text: "bad", start: 1, end: 2, head: "35", foot: 55 }]`),
    fence("wave", `${signals}, [
      { type: "curved", text: "curve", x1: 15, y1: 18, x2: 55, y2: 31 },
      { global: false, signalIndex: 0, timeStamp: 1.5 }
    ]`),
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
      chooseTheme(window, "light");
      flush();
    }
    const pane = document.querySelector(root);
    const images = pane.querySelectorAll(`img[data-wave-theme=${theme}]`);
    assert.equal(images.length, 4);
    const svg = svgOf(window, images[0]);
    assert.equal(svg.documentElement.localName, "svg");
    assert.equal(svg.documentElement.querySelector(":scope > g").getAttribute("transform"), "translate(12, 10)");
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
    const extra = svgOf(window, images[1]);
    assert.match(extra.querySelector(".curved-annotation path").getAttribute("d"), /^M 15 18 C/);
    assert.ok(extra.querySelector("#break-masks rect"));
    assert.match(pane.textContent, /Provide a signal list and optionally an annotation list separated by a comma/);
    assert.match(pane.textContent, /The second list must contain the timing annotations/);
    assert.match(pane.textContent, /JSON5: invalid character/);
    assert.equal(svgOf(window, images[2]).querySelector(".annotation"), null);
    assert.equal(svgOf(window, images[3]).querySelector(".annotation text").textContent, "legacy");
  }
});

test("preview updates immediately, samples rapid edits, and keeps both panes on the same source block", async (t) => {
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
  advance(250);
  assert.equal(renders.length, baselineRenders);
  assert.equal(preview.querySelector("#preview-target"), heading);

  const offset = source.indexOf("Text near");
  editor.edit(offset, 0, "Draft ");
  assert.equal(renders.length, baselineRenders + 1);
  flush();
  assert.match(preview.textContent, /Draft/);
  const draftHeading = preview.querySelector("#preview-target");
  editor.edit(offset, "Draft ".length, "Intermediate ");
  advance(249);
  assert.equal(renders.length, baselineRenders + 1);
  editor.edit(offset, "Intermediate ".length, "Latest ");
  advance(1);
  assert.match(renders.at(-1).source, /Latest/);
  assert.equal(preview.querySelector("#preview-target"), draftHeading);
  flush();
  assert.match(preview.textContent, /Latest/);
  assert.equal(preview.scrollTop, previewOffsets["#preview-target"] - 12);
  assert.equal(editor.getScrollTop(), editor.getTopForPosition(5, 1) - 12);
  assert.equal(editor.hasTextFocus(), true);

  const finalHeading = preview.querySelector("#preview-target");
  editor.edit(offset, 0, "Undo me ");
  editor.edit(offset, "Undo me ".length, "");
  advance(250);
  flush();
  assert.equal(renders.length, baselineRenders + 2);
  assert.equal(preview.querySelector("#preview-target"), finalHeading);

  editor.edit(offset, 0, "First sample ");
  advance(250);
  editor.edit(offset, "First sample ".length, "Newer sample ");
  advance(250);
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
    chooseTheme(window, "sand");
    assert.equal(document.documentElement.dataset.theme, "light");
    assert.equal(document.documentElement.dataset.palette, "sand");
    assert.equal(window.getComputedStyle(dark).display, "none");
    assert.notEqual(window.getComputedStyle(light).display, "none");
    assert.equal(renders.length, before);
    chooseTheme(window, "forest");
    assert.equal(document.documentElement.dataset.theme, "dark");
    assert.equal(window.localStorage.getItem("portable-docs:theme"), "forest");
  }
});

test("explicit Markdown newlines render as line breaks without changing code or preview anchors", (t) => {
  const source = [
    "# Terms", "",
    "**[[Phase]]**: first definition.",
    "**[[Lane]]**: second definition.",
    "**[[UI]]**: third definition.", "",
    "The horizontal ruler is one period. \\",
    "This is a frequency relationship.", "",
    fence("text", "raw  text\nnext line"),
  ].join("\r\n");
  const { window } = openApp(t, source);
  for (const preview of [false, true]) {
    const pane = window.document.createElement("article");
    pane.innerHTML = window.DocMarkdown.render(source, preview);
    const paragraphs = pane.querySelectorAll("p");
    assert.equal(paragraphs[0].querySelectorAll("strong > .signal-name").length, 3);
    assert.equal(paragraphs[0].querySelectorAll("br").length, 2);
    assert.equal(paragraphs[1].querySelectorAll("br").length, 1);
    assert.doesNotMatch(paragraphs[1].textContent, /\\/);
    assert.equal(pane.querySelector("pre code").textContent.trimEnd(), "raw  text\nnext line");
  }
});

test("named BlockIO and Draw.io diagrams load from a hidden Markdown footer", async (t) => {
  const block = { kind: "block", name: "Memory_Bus", diagram: { components: [], wires: [] }, svg: "<svg><text>--&gt;</text></svg>" };
  const draw = { kind: "draw", name: "Memory_Bus (2)", xml: "<mxGraphModel/>", image: "data:image/svg+xml,%3Csvg%2F%3E" };
  const markdown = ["# System", "", fence("block", "memory_bus"), fence("draw", "Memory_Bus (2)"), fence("block", "pending")].join("\n");
  const { window, editor, flush } = openApp(t, "");
  const { DocMarkdown, document } = window;
  const entries = new Map([[DocMarkdown.diagramKey(block.name), block], [DocMarkdown.diagramKey(draw.name), draw]]);
  assert.equal(DocMarkdown.uniqueDiagramName(entries, "memory_bus"), "memory_bus (3)");
  const source = DocMarkdown.writeDocument(markdown, entries);
  assert.match(source, /<!-- dockio-diagrams:v1/);
  assert.doesNotMatch(source.split("<!-- dockio-diagrams:v1")[1].slice(0, -4), /--/);
  const standardViewer = document.createElement("article");
  standardViewer.innerHTML = new window.marked.Marked().parse(source);
  assert.match(standardViewer.textContent, /Memory_Bus \(2\)/);
  assert.doesNotMatch(standardViewer.textContent, /dockio-diagrams|mxGraphModel/);
  const read = DocMarkdown.readDocument(source);
  assert.equal(read.markdown, markdown);
  assert.equal(read.diagrams.get("memory_bus").svg, block.svg);
  assert.equal(read.diagrams.get("memory_bus (2)").xml, draw.xml);
  assert.equal(DocMarkdown.diagramAt(markdown, markdown.indexOf(fence("draw", "Memory_Bus (2)"))).kind, "draw");
  const migrated = DocMarkdown.readDocument("# Legacy\r\n\r\n" + fence("blockio-diagram", JSON.stringify(block)).replaceAll("\n", "\r\n"));
  assert.ok(migrated.markdown.includes(DocMarkdown.diagramFence("block", "Block diagram")));
  assert.equal(migrated.diagrams.get("block diagram").svg, block.svg);

  window.showOpenFilePicker = async () => [{ getFile: async () => ({ name: "named.md", text: async () => source }) }];
  await delay();
  document.querySelector("#launch-open").click();
  await delay();
  flush();
  assert.equal(document.querySelectorAll("#document-view figure img").length, 3);
  document.querySelector("#mode-toggle").click();
  flush();
  assert.equal(editor.getValue(), markdown);
  assert.match(document.querySelector("#editor-preview figure:last-child").textContent, /Diagram not found/);
});

test("Markdown renders inline SVG and strips active HTML in both panes", async (t) => {
  const source = [
    '# Preview',
    '',
    '<img src="missing.png" onerror="alert(1)">',
    '<svg viewBox="0 0 20 20"><path d="M1 1L9 9" onclick="alert(1)"/></svg>',
    '<script>alert(1)</script>',
    '<iframe src="https://example.test"></iframe>',
    '<a href="javascript:alert(1)">Link</a>',
  ].join('\n');
  const { window, flush } = openApp(t, source);
  await delay();
  window.document.querySelector('#launch-open').click();
  await delay();
  flush();
  const verify = (pane) => {
    assert.equal(pane.querySelector('h1').textContent, 'Preview');
    assert.equal(pane.querySelector('svg path').getAttribute('d'), 'M1 1L9 9');
    assert.equal(pane.querySelector('a').hasAttribute('href'), false);
    assert.equal(pane.querySelector('script, iframe, [onerror], [onclick]'), null);
  };
  verify(window.document.querySelector('#document-view'));
  window.document.querySelector('#mode-toggle').click();
  flush();
  verify(window.document.querySelector('#editor-preview'));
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
  const sanitizer = dom.window.document.querySelector('script[src*="dompurify"]').src;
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
  for (const file of ["vendor/blockio/index.html?dockio", "vendor/blockio/favicon.svg", "vendor/blockio/assets/index.js", "vendor/blockio/assets/index.css"]) {
    assert.equal(responses.get(new URL(file, origin).href), read(file.split("?")[0]));
  }
  let response;
  handlers.fetch({
    request: { url: bundle, method: "GET" },
    respondWith: (promise) => { response = promise; },
  });
  assert.equal(await response, read("vendor/wavereact.js"));
  assert.equal(responses.get(worker), read("preview-worker.js"));
  assert.equal(responses.get(markdown), read("markdown-renderer.js"));
  assert.equal(responses.get(sanitizer), read("vendor/dompurify.min.js"));
  assert.ok(read("preview-worker.js").includes(new URL(bundle).pathname.slice(1) + new URL(bundle).search));
});
