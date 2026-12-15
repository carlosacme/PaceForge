/**
 * src/lib/fitWorkoutDecode.js
 * -----------------------------------------------------------
 * Lector mínimo de archivos FIT de ENTRENO planificado (file type
 * "workout": mensajes workout=26 y workout_step=27), como los que
 * exportan Garmin Connect, TrainingPeaks o generadores propios.
 *
 * Por qué existe: fit-file-parser (el que usa la importación de
 * actividades) guarda workout_step como UN objeto y cada paso pisa
 * al anterior, así que de un entreno solo quedaba el último paso y
 * la vista previa salía vacía.
 *
 * Puro (ArrayBuffer -> objeto), sin dependencias: se prueba con
 * node --test.
 * -----------------------------------------------------------
 */

const MSG_WORKOUT = 26;
const MSG_WORKOUT_STEP = 27;

const DURATION = { TIME: 0, DISTANCE: 1, OPEN: 5, REPEAT_UNTIL_STEPS_CMPLT: 6 };
const TARGET = { SPEED: 0, HEART_RATE: 1, OPEN: 2 };
const INTENSITY = { 0: "active", 1: "rest", 2: "warmup", 3: "cooldown", 4: "recovery", 5: "interval" };
const SPORT = { 1: "running", 11: "walking", 2: "cycling" };

function readValue(view, offset, size, baseType, little) {
  const t = baseType & 0x1f;
  if (t === 0x07) { // string UTF-8 terminado en 0
    const bytes = [];
    for (let i = 0; i < size; i++) {
      const c = view.getUint8(offset + i);
      if (c === 0) break;
      bytes.push(c);
    }
    return new TextDecoder("utf-8").decode(new Uint8Array(bytes));
  }
  let v;
  let invalid;
  if (size === 1) { v = view.getUint8(offset); invalid = t === 0x0a ? 0 : 0xff; }
  else if (size === 2) { v = view.getUint16(offset, little); invalid = t === 0x0b ? 0 : 0xffff; }
  else if (size === 4) { v = view.getUint32(offset, little); invalid = t === 0x0c ? 0 : 0xffffffff; }
  else return null; // arrays / 64 bits: no se usan en estos mensajes
  return v === invalid ? null : v;
}

/**
 * @param {ArrayBuffer} buffer
 * @returns {null | { name: string, sport: string, steps: Array<object> }}
 *   null si no es un FIT o no trae pasos de entreno.
 */
export function decodeFitWorkout(buffer) {
  const view = new DataView(buffer);
  if (view.byteLength < 14) return null;
  const headerSize = view.getUint8(0);
  const sig = String.fromCharCode(view.getUint8(8), view.getUint8(9), view.getUint8(10), view.getUint8(11));
  if (sig !== ".FIT") return null;
  const dataEnd = Math.min(view.byteLength, headerSize + view.getUint32(4, true));

  const defs = {};
  const workout = {};
  const steps = [];
  let pos = headerSize;
  try {
    while (pos < dataEnd) {
      const h = view.getUint8(pos++);
      if ((h & 0x80) === 0 && (h & 0x40)) { // definición
        const local = h & 0x0f;
        const hasDev = (h & 0x20) !== 0;
        pos += 1; // reservado
        const little = view.getUint8(pos++) === 0;
        const globalNum = view.getUint16(pos, little); pos += 2;
        const n = view.getUint8(pos++);
        const fields = [];
        for (let i = 0; i < n; i++) {
          fields.push({ num: view.getUint8(pos), size: view.getUint8(pos + 1), type: view.getUint8(pos + 2) });
          pos += 3;
        }
        let devSize = 0;
        if (hasDev) {
          const nd = view.getUint8(pos++);
          for (let i = 0; i < nd; i++) { devSize += view.getUint8(pos + 1); pos += 3; }
        }
        defs[local] = { globalNum, little, fields, devSize };
        continue;
      }
      const local = h & 0x80 ? (h >> 5) & 0x03 : h & 0x0f;
      const def = defs[local];
      if (!def) return null; // archivo corrupto: no inventar pasos
      const msg = {};
      for (const f of def.fields) {
        msg[f.num] = readValue(view, pos, f.size, f.type, def.little);
        pos += f.size;
      }
      pos += def.devSize;
      if (def.globalNum === MSG_WORKOUT) Object.assign(workout, msg);
      else if (def.globalNum === MSG_WORKOUT_STEP) steps.push(msg);
    }
  } catch {
    return null;
  }
  if (!steps.length) return null;

  steps.sort((a, b) => (a[254] ?? 0) - (b[254] ?? 0));
  return {
    name: String(workout[8] || "").trim(),
    sport: SPORT[workout[4]] || "running",
    steps: steps.map((m) => {
      const durationType = m[1];
      const base = {
        index: m[254] ?? 0,
        name: String(m[0] || "").trim(),
        intensity: INTENSITY[m[7]] || "active",
        notes: String(m[8] || "").trim(),
      };
      if (durationType === DURATION.REPEAT_UNTIL_STEPS_CMPLT) {
        return { ...base, repeatFrom: m[2] ?? 0, repeatCount: m[4] ?? 1 };
      }
      const out = { ...base };
      if (durationType === DURATION.TIME && m[2] != null) out.secs = m[2] / 1000;
      if (durationType === DURATION.DISTANCE && m[2] != null) out.meters = m[2] / 100;
      // Objetivo personalizado (target_value 0 + rango low/high).
      if (m[3] === TARGET.SPEED && !m[4] && m[5] && m[6]) {
        out.speedLow = m[5] / 1000; // m/s
        out.speedHigh = m[6] / 1000;
      }
      if (m[3] === TARGET.HEART_RATE && !m[4] && m[5] > 100 && m[6] > 100) {
        out.hrLow = m[5] - 100; // FIT: lpm + 100
        out.hrHigh = m[6] - 100;
      }
      return out;
    }),
  };
}

/** Expande los "repetir N veces" en pasos planos (como los guarda la app). */
export function expandFitWorkoutSteps(steps) {
  const out = [];
  const startOf = new Map(); // índice FIT -> posición en out
  for (const s of steps || []) {
    if (s.repeatCount != null) {
      const from = startOf.get(s.repeatFrom);
      if (from == null) continue;
      const block = out.slice(from);
      for (let r = 1; r < s.repeatCount; r++) out.push(...block.map((x) => ({ ...x })));
      continue;
    }
    startOf.set(s.index, out.length);
    out.push(s);
  }
  return out;
}

const fmtPace = (secsPerKm) => {
  const t = Math.round(secsPerKm);
  return `${Math.floor(t / 60)}:${String(t % 60).padStart(2, "0")}`;
};

/** Paso FIT -> fila de estructura (formato block_type de la biblioteca). */
export function fitStepToStructureRow(s) {
  let block_type = "Intervalo";
  if (s.intensity === "warmup") block_type = "Calentamiento";
  else if (s.intensity === "cooldown") block_type = "Enfriamiento";
  else if (s.intensity === "recovery" || s.intensity === "rest") block_type = "Recuperación";
  else if (/rodaje|largo|suave|easy|long/i.test(s.name)) block_type = "Rodaje";

  let duration_min = "";
  if (s.secs > 0) {
    const whole = Math.round(s.secs);
    duration_min = whole % 60 === 0 ? String(whole / 60) : `${Math.floor(whole / 60)}:${String(whole % 60).padStart(2, "0")}`;
  }
  const distance_km = s.meters > 0 ? String(Math.round(s.meters) / 1000) : "";
  // Misma convención que el resto de la app: lento-rápido ("6:00-5:28").
  const target_pace = s.speedLow > 0 && s.speedHigh > 0
    ? `${fmtPace(1000 / s.speedLow)}-${fmtPace(1000 / s.speedHigh)}`
    : "";
  const target_hr = s.hrLow && s.hrHigh ? `${s.hrLow}-${s.hrHigh}` : "";
  return {
    block_type,
    duration_min,
    distance_km,
    target_pace,
    target_hr,
    description: s.name || s.notes || "",
  };
}

/** km y minutos estimados (ritmo = centro del rango; sin ritmo, 6:00/km). */
export function estimateFitWorkoutTotals(flatSteps) {
  let km = 0;
  let secs = 0;
  for (const s of flatSteps || []) {
    const pace = s.speedLow > 0 && s.speedHigh > 0 ? (1000 / s.speedLow + 1000 / s.speedHigh) / 2 : 360;
    if (s.secs > 0) { secs += s.secs; km += s.secs / pace; }
    else if (s.meters > 0) { km += s.meters / 1000; secs += (s.meters / 1000) * pace; }
  }
  return { km: Math.round(km * 100) / 100, minutes: Math.round(secs / 60) };
}
