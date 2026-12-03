import { getShapeSegment, getLineSegment, getShapeSegmentForce, getEdgeArrow, initRender } from "./segmentRenderer";
import { getTextSegment, initTextRenderer, getTextSegmentForce } from "./segmentTextRenderer";
import { forwardRef, useState } from "react";
import React, { useMemo } from "react";
import {Grid, Cursor} from "./grid";
import TimingAnnotations from "./annotation";
import CurvedAnnotations from "./curvedAnnotation";
import BreakNotations, { BreakMaskLayer } from "./breakNotation";
import { useAppConfig, isDarkMode } from "../core/config";
import { getCanvasFill } from "./waveGeometry";
import { getPhaseOffset } from "./waveFormWindowManager";


const div = 4;
//coordinate lookup table

const patternId = "my-hatch-pattern";
const busColorScheme = {

  // Hex only: darkenHexColor cannot read CSS colour names.
  '=' : '#ffffff',
  'a' : '#808080',
  'b' : '#9fd5f5',
  'c' : '#a2fad1',
  'o' : '#ffca7a',
  'y' : '#ebf5a4',
  'g' : '#b5ebb2',
  'r' : '#f0a0b8',
  'v' : '#f0c9f2',
  'm' : '#edeca6',
  'x' : `url(#${patternId})`
};

export function getBuses()
{
  return busColorScheme;
}

//returns the main layer of the canvas, with all the signals rendered onto it
const SignalWindow = forwardRef(({
  pos,
  signals,
  anno,
  maxWaveLength,
  height,
  width,
  mouseDownSVG,
  mouseUpSVG,
  mode,
  state,
  start,
  end,
  foot,
  annotationMode,
  curveP1,
  curveP2,
  breakMode,
  onAnnotationUpdate,
  onAnnotationDelete,
  onBreakUpdate,
  onBreakDelete,
}, ref) => 
{
  const { config } = useAppConfig();
  const darkMode = isDarkMode(config);
  const canvasFill = getCanvasFill(darkMode);

  const [mouseX, setMouseX] = useState(null);
  const [mouseY, setMouseY] = useState(null);

  //console.log("singlan window");
  // Track mouse movement inside SVG
  const handleMouseMove = (event) => {
    const svg = event.currentTarget;
    const pt = svg.createSVGPoint();
    pt.x = event.clientX;
    pt.y = event.clientY;
    const cursorPoint = pt.matrixTransform(svg.getScreenCTM().inverse());
    setMouseX(cursorPoint.x); // update cursor x
    setMouseY(cursorPoint.y);
  };

  const linearAnnotations = useMemo(
    () =>
      (anno || [])
        .map((item, sourceIndex) => ({ ...item, sourceIndex }))
        .filter(
          (item) =>
            item.type !== "curved" &&
            typeof item.start === "number" &&
            typeof item.end === "number" &&
            typeof item.head === "number" &&
            typeof item.foot === "number"
        ),
    [anno]
  );

  const curvedAnnotations = useMemo(
    () =>
      (anno || [])
        .map((item, sourceIndex) => ({ ...item, sourceIndex }))
        .filter(
          (item) =>
            item.type === "curved" &&
            typeof item.x1 === "number" &&
            typeof item.y1 === "number" &&
            typeof item.x2 === "number" &&
            typeof item.y2 === "number"
        ),
    [anno]
  );

  const breakItems = useMemo(
    () =>
      (anno || [])
        .map((item, sourceIndex) => ({ ...item, sourceIndex }))
        .filter(
          (item) =>
            typeof item.signalIndex === "number" &&
            typeof item.timeStamp === "number" &&
            typeof item.global === "boolean"
        ),
    [anno]
  );

  return(
    <svg 
      ref={ref} 
      id="mainLayer" 
      x={pos.x}
      y={pos.y}
      width={width} 
      height={height}
      viewBox={`0 0 ${width} ${height}`}
      style={{ display: "block", backgroundColor: canvasFill }}
      onMouseMove={handleMouseMove}
      onMouseDown={mouseDownSVG}
      onMouseUp={mouseUpSVG}
    >
    <DiagonalHatchPattern stroke={darkMode ? "#ffffff" : "#535353"} />
    <Grid
      maxWaveLength={maxWaveLength}
      signalCount={signals.length}
    />
    <Cursor 
      mouseX={mouseX}
      mouseY={mouseY} 
      height={height} 
      mode={mode}
      state={state}
      start={start}
      end={end}
      foot={foot}
      annotationMode={annotationMode}
      curveP1={curveP1}
      curveP2={curveP2}
    />
    <AllSignals
      signals={signals}
      viewMode={darkMode}
    />
    <BreakMaskLayer
      breaks={breakItems}
      signalCount={signals.length}
      fill={canvasFill}
    />
    <TimingAnnotations
      annotations={linearAnnotations}
      mode={mode === "annotation" && annotationMode === "edit"}
      onUpdate={onAnnotationUpdate}
    />
    <CurvedAnnotations
      annotations={curvedAnnotations}
      mode={mode === "annotation" && annotationMode === "edit"}
      onUpdate={onAnnotationUpdate}
      onDelete={onAnnotationDelete}
    />
    <BreakNotations
      breaks={breakItems}
      signalCount={signals.length}
      darkMode={darkMode}
      mode={mode === "break" && breakMode === "edit"}
      onUpdate={onBreakUpdate}
      onDelete={onBreakDelete}
    />
    </svg>

  );
});

export default SignalWindow;

function AllSignals({
  signals,
  viewMode,
}) {

    const config = useAppConfig().config;
    return signals
      .map((signal, i) => {
        if (
          typeof signal === "object" &&
          Object.keys(signal).length === 0
        ) {
          return null;
        }
        
        // A trace is a thin stroke, so it takes the colour at full strength
        // rather than the washed out fill that bus bodies use.
        const color =
          Object.keys(signal).includes("color") &&
          Object.keys(busColorScheme).includes(signal.color)
            ? busColorScheme[signal.color]
            : viewMode
            ? "white"
            : "black";

        return (
          <Signal
            key={i}
            wave={signal.wave}
            data={signal.data}
            idx={i}
            UnscaledDx={config.dx}
            dy={config.dy}
            offsetY={config.offsetY}
            lineWidth={signal.width}
            Rawscale={signal.scale}
            phase={signal.phase}
            differential={signal.differential}
            lineColor={color}
            textColor={viewMode ? "white" : "black"}
          />
        );
      })
      .filter(Boolean);
    }

function Signal({
  wave,
  data,
  idx,
  UnscaledDx,
  dy,
  offsetY,
  lineWidth = 1,
  Rawscale = 1,
  phase,
  differential,
  lineColor,
  textColor,
}) {

  const { traces, busShapes, busColors, texts } = useMemo(() => {
    const waveY = idx * (dy + offsetY) + 15;
    const cycleWidth = UnscaledDx * Rawscale;
    const shift = getPhaseOffset(phase, cycleWidth);
    const busShapes = [];
    const busColors = [];
    const texts = [];
    const traces = [];

    initRender(UnscaledDx, dy, div, waveY, Rawscale, lineWidth % 2 !== 0);
    initTextRenderer(UnscaledDx, dy, waveY, Rawscale, data);

    const initialState = /^[0nN]$/.test(wave[0]) ? "1" : "0";
    for (let side = 0; side < (differential ? 2 : 1); side++) {
      const isComplement = side === 1;
      let last = isComplement ? getComplement(initialState) : initialState;
      const points = [];
      const arrows = [];
      const addBus = (shape, label) => {
        if (shape) {
          busShapes.push(shape);
          busColors.push(busColorScheme[last]);
        }
        if (Array.isArray(label)) texts.push(...label);
        else if (label) texts.push(label);
      };

      for (let i = 0; i < wave.length; i++) {
        const symbol = isComplement ? getComplement(wave[i]) : wave[i];
        const previous = getRenderState(last);
        const current = getRenderState(symbol);
        const x = i * cycleWidth + shift;
        const segment = getLineSegment(current, previous, x);
        if (segment) {
          points.push(segment);
          if ("PNHL".includes(symbol)) {
            const direction = symbol === "P" ? -1 : symbol === "N" ? 1 : 0;
            arrows.push(getEdgeArrow(current, previous, x, direction));
          }
        }
        if (!isComplement) {
          addBus(getShapeSegment(current, previous, x),
            getTextSegment(symbol === "x" ? "X" : current, previous, x));
        }
        if (symbol !== ".") last = symbol;
      }

      // Close the last bus when no following state ends it.
      if (!isComplement) addBus(getShapeSegmentForce(), getTextSegmentForce());
      traces.unshift({ d: points.join(" "), arrows: arrows.filter(Boolean).join(" "), isComplement });
    }
    return { traces, busShapes, busColors, texts };
  }, [wave, data, idx, UnscaledDx, dy, offsetY, Rawscale, phase, differential, lineWidth]);

  return (
    <>
      {/* Bus Shapes */}
      {busShapes.map((shape, i) => (
        <path
          key={`bus-${i}`}
          d={shape}
          stroke="none"
          strokeWidth={0}
          fill={darkenHexColor(busColors[i], 20)}
          fillOpacity="1"
        />
      ))}

      {traces.map(({ d, arrows, isComplement }) => d && (
        <g key={Number(isComplement)} opacity={isComplement ? 0.35 : undefined}>
          <path
            d={d}
            stroke={lineColor}
            fill="none"
            strokeWidth={lineWidth}
            strokeDasharray={isComplement ? "4 4" : undefined}
          />
          {arrows && (
            <path d={arrows} stroke={lineColor} fill="none" strokeWidth={1}
              strokeLinecap="round" strokeLinejoin="round" />
          )}
        </g>
      ))}

      {/* Text */}
      <text
        x={0}
        y={0}
        fill={textColor}
        fontFamily="monospace"
        textAnchor="middle"
        pointerEvents="none"
        className="dynamic-text"
      >
        {/* Here */}
        {texts}
      </text>
    </>
  );
}



//Pattern generator function for 'X'
function DiagonalHatchPattern({
  id = patternId,
  size = 5,
  stroke = "#ffffff",
  strokeWidth = 1,
  rotation = 45,
}) {
  return (
    <defs>
      <pattern
        id={id}
        patternUnits="userSpaceOnUse"
        width={size}
        height={size}
        patternTransform={`rotate(${rotation})`}
      >
        <path
          d={`M 0 0 L 0 ${size}`}
          stroke={stroke}
          strokeWidth={strokeWidth}
        />
      </pattern>
    </defs>
  );
}

function getRenderState(symbol) {
  if (Object.hasOwn(busColorScheme, symbol)) return "B";
  const state = symbol.toUpperCase();
  // Clock symbols describe the first half of a cycle.
  if (state === "P") return "N";
  if (state === "N") return "P";
  return state;
}

const complement = { "0": "1", "1": "0", p: "n", n: "p", h: "l", l: "h", P: "N", N: "P", H: "L", L: "H" };

function getComplement(symbol) {
  return complement[symbol] ?? symbol;
}

function darkenHexColor(hex, percent) {

    try{
      if(typeof hex !== "string") return undefined;
      if(hex.startsWith("url(")) return hex; //pattern fill, do not darken

      let digits = hex.replace(/^#/, '');
      if(digits.length === 3) digits = digits.replace(/./g, (c) => c + c);
      // A colour we cannot read as hex would darken to a stray black, so hand
      // it back untouched instead.
      if(!/^[0-9a-f]{6}$/i.test(digits)) return hex;

      // Convert hex to RGB
      let r = parseInt(digits.substring(0, 2), 16);
      let g = parseInt(digits.substring(2, 4), 16);
      let b = parseInt(digits.substring(4, 6), 16);

      // Calculate darkening amount
      const amount = Math.round(2.55 * percent); // percentage of 255

      // Darken RGB values, ensuring they don't go below 0
      r = Math.max(0, r - amount);
      g = Math.max(0, g - amount);
      b = Math.max(0, b - amount);

      // Convert RGB back to hex
      const newHex = ((1 << 24) + (r << 16) + (g << 8) + b).toString(16).slice(1);

      //50 for opacity
      return `#${newHex}50`;
    }catch{
      return hex;
    }
}
