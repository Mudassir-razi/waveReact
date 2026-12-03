import { DEFAULT_CONFIG } from "./config";
import { mapAnnotationY, windowYToPixels } from "./waveGeometry";

function formatList(items, indent = "") {
  const grouped = typeof items[0] === "string";
  const rows = grouped ? items.slice(1) : items;
  const opening = grouped ? "[" + JSON.stringify(items[0]) : "[";
  if (!rows.length) return opening + "]";

  const rowIndent = indent + "  ";
  const lines = rows.map(row => rowIndent + (Array.isArray(row)
    ? formatList(row, rowIndent)
    : JSON.stringify(row)));
  return opening + (grouped ? "," : "") + "\n" + lines.join(",\n") + "\n" + indent + "]";
}

export function formatDockioWaveCode(signals, annotations, cycleWidth = DEFAULT_CONFIG.dx) {
  const converted = annotations.map(annotation => {
    const item = mapAnnotationY(annotation, y => windowYToPixels(y, DEFAULT_CONFIG));
    if (item?.type === "curved") {
      for (const key of ["x1", "x2", "cx", "h1x", "h2x"]) {
        if (Number.isFinite(item[key])) item[key] = item[key] * DEFAULT_CONFIG.dx / cycleWidth;
      }
    }
    return item;
  });
  return [
    "```wave",
    formatList(signals) + ",",
    formatList(converted),
    "```",
  ].join("\n");
}
