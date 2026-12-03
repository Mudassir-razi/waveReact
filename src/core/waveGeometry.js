export const DIAGRAM_MARGIN = { left: 12, top: 10 };

/** Canvas fill used to mask signals at break discontinuities. */
export function getCanvasFill(darkMode) {
  return darkMode ? "#111111" : "#ffffff";
}

/** Shared vertical layout for signal rows, grid, and break marks. */
export function getSignalWaveY(signalIndex, dy, offsetY) {
  return signalIndex * (dy + offsetY) + 15;
}

// The window starts at 0. Positive integers align with the one-based
// signal ceilings, with the space above the first ceiling spanning 0–1.
export function windowYToPixels(y, { dy, offsetY }) {
  const firstCeiling = getSignalWaveY(0, dy, offsetY);
  return y <= 1 ? y * firstCeiling : getSignalWaveY(y - 1, dy, offsetY);
}

export function pixelsToWindowY(y, { dy, offsetY }) {
  const firstCeiling = getSignalWaveY(0, dy, offsetY);
  return y <= firstCeiling ? y / firstCeiling : 1 + (y - firstCeiling) / (dy + offsetY);
}

export function roundWindowY(y) {
  return Number(y.toFixed(1));
}

export function mapAnnotationY(annotation, mapY) {
  if (!annotation || typeof annotation !== "object" || Array.isArray(annotation)) return annotation;

  const fields = annotation.type === "curved" ? ["y1", "y2", "cy", "h1y", "h2y"] : ["head", "foot"];
  const mapped = { ...annotation };
  for (const field of fields) {
    if (Number.isFinite(annotation[field])) mapped[field] = mapY(annotation[field]);
  }
  return mapped;
}

export function getSignalRowCenterY(signalIndex, dy, offsetY) {
  return getSignalWaveY(signalIndex, dy, offsetY) + dy / 2;
}

/** Top/bottom bounds for a break mark spanning one signal row plus margin. */
export function getSignalBreakBounds(signalIndex, dy, offsetY, margin = 5) {
  const waveY = getSignalWaveY(signalIndex, dy, offsetY);
  return {
    top: waveY - margin,
    bottom: waveY + dy + margin,
    center: waveY + dy / 2,
  };
}
