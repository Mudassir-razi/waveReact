// const testFile = [
//     {name: "sig1", wave : "1..0."},
//     {name: "sig1", wave : "1..0."},
//     {name: "sig1", wave : "1..0."},
//     ['group1',  {name: "sig1", wave : "1..0."},
//                 {name: "sig1", wave : "1..0."},
//                 {name: "sig1", wave : "1..0."},
//                 ['group11', {name: "sig1", wave : "1..0."},
//                             {name: "sig1", wave : "1..0."},
//                 ]
//     ],
//     ['group2',  {name: "sig1", wave : "1..0."},
//                 {name: "sig1", wave : "1..0."},
//     ]
// ];


var hierList = [];
var signalNameList = [];
var flatLine = 0;
var maxDepth = 0;
var maxNameLength = 0;

/**
 * Extractes bracket information (text, start, end, depth) from signals
 * @param {List } signals signal list
 * @returns list of group bracket parameters
 */
export function getHierarchy(signals)
{
    hierList = [];
    signalNameList = [];
    flatLine = 0;
    maxDepth = 0;
    maxNameLength = 0;
    configureHierarchy(signals);
    return hierList;
}

//Returns various important parameters regarding name divider
export function getSignalNames() {return signalNameList};
export function getMaxLevel(){return maxDepth;}
export function getMaxNameLength(){return maxNameLength;}

/**
 * Returns the maximum length of the wave in the signal list
 * @param {List } flatSignal flat signal list
 */
export function getMaxWaveLength(flatSignal)
{
    return flatSignal.reduce((maxLen, { wave, scale, phase }) => {
        if (!wave) return maxLen;
        return Math.max(maxLen, Math.ceil(wave.length * scale + getPhaseOffset(phase, scale)));
    }, 0);
}

export function getPhaseOffset(phase, cycleWidth) {
    return phase * cycleWidth / 10;
}

const LEGACY_COMPLEMENT = /[ \t]+~\s*$/;

function getSignalLabels(name, wave) {
    const separator = name.indexOf(",");
    if (separator !== -1) return [name.slice(0, separator).trim(), name.slice(separator + 1).trim()];
    if (LEGACY_COMPLEMENT.test(wave)) {
        const labels = name.trim().split(/\s+/);
        if (labels.length === 2) return labels;
    }
    return [name];
}

function configureHierarchy(signals, level=0)
{
    const len = signals.length;
    maxDepth = max(maxDepth, level);
    for(var i = 0;i < len;i++)
    {
        const signal = signals[i];
        if(Array.isArray(signal))
        {
            const groupName = typeof signal[0] === 'string' ? signal[0] : " ";
            let newInstance = {text : groupName , start : flatLine, end : flatLine, level : level+1};
            configureHierarchy(signal, level+1);
            newInstance.end = flatLine-1;
            hierList.push(newInstance);
        }
        else if(typeof signal === 'object'){
            if(Object.keys(signal).length !== 0){
                const labels = getSignalLabels(signal.name, signal.wave);
                signalNameList.push(labels);
                maxNameLength = Math.max(maxNameLength, ...labels.map((label) => label.length));
            }
            else signalNameList.push([]);
            
            flatLine++;
        }
    }
}


export function standardizeSignal(signals, { strict = false } = {})
{
    var i;
    var standardSignal = [];
    for(i = 0; i < signals.length; i++){
        if(typeof signals[i] === "object" &&
            signals[i]  !== null &&
            Object.keys(signals[i]).length === 0 &&
            signals[i].constructor === Object)
            {
                standardSignal.push({});
                continue;
            } 
        else {
            var name = Object.keys(signals[i]).includes("name") ? signals[i].name : " ";
            const phase = Number(signals[i].phase ?? 0);
            var signal;
            var data;
            try {
                signal = expandWavePattern(signals[i].wave, { strict }).trimEnd();
                data = expandDataLabels(signals[i].data, { strict });
            } catch (error) {
                throw new Error(`Row ${i + 1} (${name}): ${error.message}`);
            }
            var lineWidth = parseInt(signals[i].width) || 1;
            const rawScale = parseFloat(signals[i].scale);
            const scale = Number.isFinite(rawScale) && rawScale > 0 ? rawScale : 1;
            const phaseActual = Number.isFinite(phase) ? Math.max(-10, Math.min(10, phase)) : 0;
            const differential = name.includes(",") || LEGACY_COMPLEMENT.test(signal);
            const newSignal = { name, wave: signal.replace(LEGACY_COMPLEMENT, ""), data, scale,
                phase: phaseActual, width: lineWidth, color: signals[i].color, differential };
            standardSignal.push(newSignal);
        }
        
      }
      return standardSignal;
}

/** A wave longer than this cannot be read anyway, and drawing it hangs the tab. */
export const MAX_WAVE_LENGTH = 10000;
const MAX_LABEL_TEXT = 200000;
const COUNTER = /([ud])([dboxhc])\(([^()]*)\)/i;
const RADICES = { d: 10, c: 10, b: 2, o: 8, x: 16, h: 16 };

function splitLabels(source) {
  const labels = [];
  let start = 0;
  for (const match of source.matchAll(/\([^()]*\)|,/g)) {
    if (match[0] !== ",") continue;
    labels.push(source.slice(start, match.index));
    start = match.index + 1;
  }
  labels.push(source.slice(start));
  return labels;
}

/** Expands counters into one label per value. Semicolons also work in saved files. */
export function expandDataLabels(input, { strict = false } = {}) {
  const source = Array.isArray(input) ? input.join(",") : String(input ?? "");
  const labels = [];
  let remainingText = MAX_LABEL_TEXT;

  for (const raw of splitLabels(source)) {
    if (labels.length >= MAX_WAVE_LENGTH || remainingText <= 0) {
      if (strict) throw new Error("Too many bus labels");
      break;
    }
    const label = raw.trim();
    const counter = COUNTER.exec(label);
    if (!counter) {
      if (strict && /[ud][dboxhc]\(/i.test(label)) throw new Error("Unclosed data counter");
      const repeat = /^\(([^(),]+),\s*(\d+)\)$/.exec(label);
      const value = repeat
        ? repeat[1].repeat(Math.min(Number(repeat[2]), Math.floor(remainingText / repeat[1].length)))
        : label;
      if (strict && (value.length > remainingText ||
        (repeat && Number(repeat[2]) * repeat[1].length > remainingText))) {
        throw new Error("Bus label text is too long");
      }
      labels.push(value);
      remainingText -= value.length;
      continue;
    }

    const [, direction, base, argumentsText] = counter;
    const args = argumentsText.split(/[,;]/).map((arg) => arg.trim());
    const [start, count, step = 1] = args.map((arg) => arg.startsWith("-")
      ? -Number(arg.slice(1))
      : Number(arg.replace(/^\+/, "")));
    const delta = direction.toLowerCase() === "u" ? step : -step;
    const radix = RADICES[base.toLowerCase()];
    const end = start + Math.max(0, count - 1) * delta;
    if (args.length < 2 || args.length > 3 || !args.every((arg) => /^[+-]?(?:\d+|0[xob][0-9a-f]+)$/i.test(arg))
      || ![start, count, step, end].every(Number.isSafeInteger) || count < 0) {
      if (strict) throw new Error("Data counter needs an integer start, a nonnegative count, and an optional integer step");
      labels.push(label);
      remainingText -= label.length;
      continue;
    }

    const prefix = label.slice(0, counter.index);
    const suffix = label.slice(counter.index + counter[0].length);
    const limit = Math.min(count, MAX_WAVE_LENGTH - labels.length);
    if (strict && count > limit) throw new Error("Too many bus labels");
    for (let i = 0; i < limit; i++) {
      const value = (start + i * delta).toString(radix).toUpperCase();
      const next = prefix + value + suffix;
      if (next.length > remainingText) {
        if (strict) throw new Error("Bus label text is too long");
        break;
      }
      labels.push(next);
      remainingText -= next.length;
    }
  }
  return labels;
}

export function expandWavePattern(input, { strict = false } = {}) {
  const source = String(input ?? "");
  let wave = "";
  let end = 0;
  for (const match of source.matchAll(/\(([^(),]+),\s*(\d+)\)/g)) {
    const [expression, pattern, count] = match;
    wave += source.slice(end, match.index);
    const remaining = MAX_WAVE_LENGTH - wave.length;
    const repetitions = Number(count);
    if (remaining < repetitions * pattern.length) {
      if (strict) throw new Error(`Wave exceeds ${MAX_WAVE_LENGTH} characters after expansion`);
      return (wave + pattern.repeat(Math.max(0, Math.ceil(remaining / pattern.length)))).slice(0, MAX_WAVE_LENGTH);
    }
    wave += pattern.repeat(repetitions);
    end = match.index + expression.length;
  }
  wave += source.slice(end);
  if (strict && wave.length > MAX_WAVE_LENGTH) {
    throw new Error(`Wave exceeds ${MAX_WAVE_LENGTH} characters after expansion`);
  }
  return wave.slice(0, MAX_WAVE_LENGTH);
}

function max(a, b){ return a > b ? a : b;}

