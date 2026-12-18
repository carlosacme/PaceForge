/**
 * Ajuste de ritmo por calor y humedad (puro).
 *
 * Regla de suma temperatura + punto de rocío en °F (Mark Hadley, usada por
 * muchos entrenadores): por debajo de 100 no hay ajuste; por encima de 180 no
 * se recomienda correr fuerte. El punto de rocío mide la humedad real del aire:
 * con rocío alto el sudor no se evapora y el cuerpo no se enfría.
 */

/** Punto de rocío (°C) por la fórmula de Magnus. */
export function dewPointC(tempC, rh) {
  const t = Number(tempC);
  const h = Math.max(1, Math.min(100, Number(rh)));
  if (!Number.isFinite(t) || !Number.isFinite(h)) return null;
  const a = 17.62;
  const b = 243.12;
  const g = Math.log(h / 100) + (a * t) / (b + t);
  return (b * g) / (a - g);
}

const toF = (c) => (c * 9) / 5 + 32;

/** Tramos (suma °F → % más lento, interpolado dentro del tramo). */
const TABLE = [
  [100, 0, 0],
  [110, 0, 0.5],
  [120, 0.5, 1],
  [130, 1, 2],
  [140, 2, 3],
  [150, 3, 4.5],
  [160, 4.5, 6],
  [170, 6, 8],
  [180, 8, 10],
];

/**
 * @returns {{sumF: number, pct: number, level: "ok"|"mild"|"high"|"extreme", hardNotAdvised: boolean} | null}
 */
export function heatAdjustment(tempC, rh) {
  const dew = dewPointC(tempC, rh);
  if (dew == null) return null;
  const sumF = Math.round(toF(Number(tempC)) + toF(dew));
  let pct = 0;
  if (sumF > 180) pct = 10;
  else {
    let lo = 0;
    for (const [limit, from, to] of TABLE) {
      if (sumF <= limit) {
        pct = sumF <= 100 ? 0 : from + ((to - from) * (sumF - lo)) / (limit - lo);
        break;
      }
      lo = limit;
    }
  }
  pct = Math.round(pct * 10) / 10;
  const level = sumF > 170 ? "extreme" : sumF > 150 ? "high" : sumF > 120 ? "mild" : "ok";
  return { sumF, pct, level, hardNotAdvised: sumF > 180, dewC: Math.round(dew) };
}

const toS = (mmss) => {
  const m = String(mmss || "").match(/(\d{1,2}):(\d{2})/);
  return m ? Number(m[1]) * 60 + Number(m[2]) : null;
};
const fmt = (s) => {
  const r = Math.round(s);
  return `${Math.floor(r / 60)}:${String(r % 60).padStart(2, "0")}`;
};

/** "4:18-4:12" con +3 % → "4:26-4:20". Deja intacto lo que no sea un ritmo. */
export function adjustPaceText(text, pct) {
  if (!pct) return text;
  return String(text || "").replace(/(\d{1,2}):(\d{2})/g, (m) => fmt(toS(m) * (1 + pct / 100)));
}

/**
 * Mejor franja para correr entre 5 a. m. y 8 p. m. (hora local) en las
 * próximas ~24 h: la de menor ajuste (empate: la más temprana).
 * @param {Array<{time: string, temp: number, humidity: number}>} slots ISO local o UTC
 */
export function bestRunSlot(slots, { now = new Date(), fromHour = 5, toHour = 20 } = {}) {
  const horizon = now.getTime() + 30 * 3600000;
  const cand = (slots || [])
    .map((s) => ({ ...s, d: new Date(s.time), adj: heatAdjustment(s.temp, s.humidity) }))
    .filter((s) => s.adj && s.d.getTime() >= now.getTime() - 3600000 && s.d.getTime() <= horizon)
    .filter((s) => s.d.getHours() >= fromHour && s.d.getHours() <= toHour);
  if (!cand.length) return null;
  return cand.reduce((b, s) => (s.adj.sumF < b.adj.sumF ? s : b));
}

/** Ritmos objetivo de calidad del entreno (sin calentamiento/rodaje/recuperación). */
export function qualityTargets(structure) {
  const out = [];
  for (const s of structure || []) {
    const zone = String(s?.target_zone || s?.zone || "").toUpperCase();
    const block = String(s?.block_type || "");
    if (/recuperaci|calentamiento|enfriamiento/i.test(block) || zone === "E") continue;
    const pace = String(s?.target_pace || "").replace(/\/km/i, "").trim();
    if (!/\d:\d{2}/.test(pace)) continue;
    const label = zone || "Ritmo";
    if (!out.some((o) => o.pace === pace)) out.push({ label, pace });
  }
  return out.slice(0, 4);
}
