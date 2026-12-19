/**
 * src/lib/fitWorkoutEncode.js
 * -----------------------------------------------------------
 * Escribe un archivo FIT de ENTRENO planificado (file type 5 "workout")
 * a partir de los pasos que la app ya calcula para el reloj
 * (getWorkoutDetailGroups): calentamiento, series con "repetir N veces",
 * recuperaciones y enfriamiento, con rango de ritmo como objetivo.
 *
 * Sin dependencias: mensajes file_id (0), workout (26) y workout_step (27)
 * según el protocolo FIT, con su CRC. El lector propio
 * (fitWorkoutDecode.js) lo vuelve a leer en las pruebas.
 * -----------------------------------------------------------
 */

const CRC_TABLE = [
  0x0000, 0xcc01, 0xd801, 0x1400, 0xf001, 0x3c00, 0x2800, 0xe401,
  0xa001, 0x6c00, 0x7800, 0xb401, 0x5000, 0x9c01, 0x8801, 0x4400,
];
export function fitCrc(bytes, start = 0, end = bytes.length, crc = 0) {
  let c = crc;
  for (let i = start; i < end; i += 1) {
    const b = bytes[i];
    let tmp = CRC_TABLE[c & 0xf];
    c = (c >> 4) & 0x0fff;
    c = c ^ tmp ^ CRC_TABLE[b & 0xf];
    tmp = CRC_TABLE[c & 0xf];
    c = (c >> 4) & 0x0fff;
    c = c ^ tmp ^ CRC_TABLE[(b >> 4) & 0xf];
  }
  return c;
}

// Tipos base FIT.
const T = { enum: 0x00, uint16: 0x84, uint32: 0x86, uint32z: 0x8c, string: 0x07 };
const SIZE = { [T.enum]: 1, [T.uint16]: 2, [T.uint32]: 4, [T.uint32z]: 4 };

const DURATION = { TIME: 0, DISTANCE: 1, OPEN: 5, REPEAT: 6 };
const TARGET = { SPEED: 0, OPEN: 2 };
const INTENSITY = { active: 0, rest: 1, warmup: 2, cooldown: 3, recovery: 4 };
const FIT_EPOCH_MS = Date.UTC(1989, 11, 31, 0, 0, 0);

/** UTF-8 recortado sin partir caracteres, con 0 final, en un campo de `size` bytes. */
function fitString(text, size) {
  const enc = new TextEncoder();
  const out = new Uint8Array(size);
  let bytes = enc.encode(String(text || ""));
  if (bytes.length > size - 1) {
    let s = String(text || "");
    while (s && enc.encode(s).length > size - 1) s = s.slice(0, -1);
    bytes = enc.encode(s);
  }
  out.set(bytes);
  return out;
}

class Writer {
  constructor() { this.parts = []; this.len = 0; }
  bytes(arr) { const u = arr instanceof Uint8Array ? arr : Uint8Array.from(arr); this.parts.push(u); this.len += u.length; }
  u8(v) { this.bytes([v & 0xff]); }
  u16(v) { this.bytes([v & 0xff, (v >> 8) & 0xff]); }
  u32(v) { const x = v >>> 0; this.bytes([x & 0xff, (x >> 8) & 0xff, (x >> 16) & 0xff, (x >>> 24) & 0xff]); }
  concat() {
    const out = new Uint8Array(this.len);
    let o = 0;
    for (const p of this.parts) { out.set(p, o); o += p.length; }
    return out;
  }
}

/** Mensaje de definición (little endian). fields: [{num, type, size?}] */
function define(w, local, globalNum, fields) {
  w.u8(0x40 | local);
  w.u8(0); // reservado
  w.u8(0); // little endian
  w.u16(globalNum);
  w.u8(fields.length);
  for (const f of fields) {
    w.u8(f.num);
    w.u8(f.size ?? SIZE[f.type]);
    w.u8(f.type);
  }
}

function writeData(w, local, fields, values) {
  w.u8(local);
  fields.forEach((f, i) => {
    const v = values[i];
    if (f.type === T.string) w.bytes(fitString(v, f.size));
    else if (f.type === T.enum) w.u8(v == null ? 0xff : v);
    else if (f.type === T.uint16) w.u16(v == null ? 0xffff : v);
    else if (f.type === T.uint32) w.u32(v == null ? 0xffffffff : v);
    else if (f.type === T.uint32z) w.u32(v == null ? 0 : v);
  });
}

/** "5:28-5:22" (lento-rápido) o "5:25" → { low, high } en m/s × 1000. */
export function paceToSpeedRange(pace) {
  const m = String(pace || "").match(/(\d+):(\d{2})(?:\s*[-–]\s*(\d+):(\d{2}))?/);
  if (!m) return null;
  const a = +m[1] * 60 + +m[2];
  const b = m[3] != null ? +m[3] * 60 + +m[4] : a;
  const slow = Math.max(a, b);
  const fast = Math.min(a, b);
  if (!(slow > 0 && fast > 0)) return null;
  return { low: Math.round((1000 / slow) * 1000), high: Math.round((1000 / fast) * 1000) };
}

const intensityOf = (step) => {
  const k = String(step.kind || "").toLowerCase();
  const l = String(step.label || "").toLowerCase();
  if (/warm|calent|activ/.test(k) || /calent|warm/.test(l)) return INTENSITY.warmup;
  if (/cool|enfri/.test(k) || /enfri|cool/.test(l)) return INTENSITY.cooldown;
  if (/recov|rest|recup/.test(k) || /recup|recov|descanso|trote suave entre/.test(l)) return INTENSITY.recovery;
  return INTENSITY.active;
};

/** Paso de la app → valores de workout_step. */
function stepValues(step, index) {
  let durationType = DURATION.OPEN;
  let durationValue = null;
  if (step.distKm != null && Number(step.distKm) > 0) {
    durationType = DURATION.DISTANCE;
    durationValue = Math.round(Number(step.distKm) * 1000 * 100); // cm
  } else if (Number(step.secs) > 0) {
    durationType = DURATION.TIME;
    durationValue = Math.round(Number(step.secs) * 1000); // ms
  }
  const sp = paceToSpeedRange(step.pace);
  return [
    index,
    step.label || "Paso",
    durationType,
    durationValue,
    sp ? TARGET.SPEED : TARGET.OPEN,
    sp ? 0 : null,
    sp ? sp.low : null,
    sp ? sp.high : null,
    intensityOf(step),
    step.description || "",
  ];
}

/**
 * groups: salida de getWorkoutDetailGroups().groups
 *   [{type:"single", step}, {type:"repeat", reps, steps:[...]}]
 * @returns {Uint8Array}
 */
export function encodeFitWorkout({ name, groups, createdAt = new Date() }) {
  const stepRows = [];
  for (const g of groups || []) {
    if (g.type === "repeat" && Array.isArray(g.steps) && g.steps.length && g.reps > 1) {
      const from = stepRows.length;
      for (const s of g.steps) stepRows.push(stepValues(s, stepRows.length));
      stepRows.push({ repeatFrom: from, reps: g.reps, index: stepRows.length });
    } else if (g.type === "repeat" && Array.isArray(g.steps)) {
      for (const s of g.steps) stepRows.push(stepValues(s, stepRows.length));
    } else if (g.step) {
      stepRows.push(stepValues(g.step, stepRows.length));
    }
  }
  if (!stepRows.length) throw new Error("El entreno no tiene pasos para el reloj.");

  const w = new Writer();
  // file_id
  const fileIdFields = [
    { num: 0, type: T.enum }, { num: 1, type: T.uint16 }, { num: 2, type: T.uint16 },
    { num: 3, type: T.uint32z }, { num: 4, type: T.uint32 },
  ];
  define(w, 0, 0, fileIdFields);
  const created = Math.max(0, Math.floor((createdAt.getTime() - FIT_EPOCH_MS) / 1000));
  writeData(w, 0, fileIdFields, [5, 255, 0, (created % 0xfffffff) + 1, created]);
  // workout
  const wktFields = [{ num: 4, type: T.enum }, { num: 6, type: T.uint16 }, { num: 8, type: T.string, size: 40 }];
  define(w, 1, 26, wktFields);
  writeData(w, 1, wktFields, [1, stepRows.length, name || "Entreno"]);
  // workout_step
  const stepFields = [
    { num: 254, type: T.uint16 }, { num: 0, type: T.string, size: 24 }, { num: 1, type: T.enum },
    { num: 2, type: T.uint32 }, { num: 3, type: T.enum }, { num: 4, type: T.uint32 },
    { num: 5, type: T.uint32 }, { num: 6, type: T.uint32 }, { num: 7, type: T.enum },
    { num: 8, type: T.string, size: 48 },
  ];
  define(w, 2, 27, stepFields);
  for (const r of stepRows) {
    if (r.reps != null) {
      writeData(w, 2, stepFields, [r.index, "", DURATION.REPEAT, r.repeatFrom, TARGET.OPEN, r.reps, null, null, INTENSITY.active, ""]);
    } else {
      writeData(w, 2, stepFields, r);
    }
  }
  const data = w.concat();

  const header = new Uint8Array(14);
  const hv = new DataView(header.buffer);
  hv.setUint8(0, 14);
  hv.setUint8(1, 0x20); // protocolo 2.0
  hv.setUint16(2, 2132, true); // perfil 21.32
  hv.setUint32(4, data.length, true);
  header.set([0x2e, 0x46, 0x49, 0x54], 8); // ".FIT"
  hv.setUint16(12, fitCrc(header, 0, 12), true);

  const out = new Uint8Array(14 + data.length + 2);
  out.set(header, 0);
  out.set(data, 14);
  const crc = fitCrc(out, 0, 14 + data.length);
  out[out.length - 2] = crc & 0xff;
  out[out.length - 1] = (crc >> 8) & 0xff;
  return out;
}

/** Nombre de archivo seguro: "2026-12-20 Series 6x1000.fit" → sin tildes ni símbolos. */
export function fitFileName(workout) {
  const base = `${String(workout?.scheduled_date || "").slice(0, 10)} ${workout?.title || "entreno"}`
    .normalize("NFD").replace(/[\u0300-\u036f]/g, "")
    .replace(/[^A-Za-z0-9 ._-]+/g, " ").replace(/\s+/g, " ").trim();
  return `${base || "entreno"}.fit`;
}
