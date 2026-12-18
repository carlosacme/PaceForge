/**
 * Resumen del año del atleta (puro) + tarjeta 1080x1350 para compartir.
 */
import { SHARE_W, SHARE_H } from "./shareCard.js";

const MESES = ["enero", "febrero", "marzo", "abril", "mayo", "junio", "julio", "agosto", "septiembre", "octubre", "noviembre", "diciembre"];
const NON_RUN = new Set(["strength", "fuerza", "rest", "descanso", "cross", "gym"]);
const pos = (v) => {
  const n = Number(v);
  return Number.isFinite(n) && n > 0 ? n : null;
};
const ymd = (d) => String(d || "").slice(0, 10);

/** km reales (reloj) o, si no hay, los registrados a mano. */
const realKm = (w) => pos(w.actual_distance_km) ?? pos(w.manual_distance_km);
const realMin = (w) => pos(w.actual_duration_min) ?? pos(w.manual_duration_min);
const paceOf = (w) => {
  const p = pos(w.actual_avg_pace_s);
  if (p && p >= 150 && p <= 720) return p;
  const km = realKm(w);
  const min = realMin(w);
  const q = km && min ? (min * 60) / km : null;
  return q && q >= 150 && q <= 720 ? q : null;
};

function isoWeek(ymdStr) {
  const [y, m, d] = ymdStr.split("-").map(Number);
  const t = new Date(Date.UTC(y, m - 1, d));
  const day = (t.getUTCDay() + 6) % 7;
  t.setUTCDate(t.getUTCDate() - day + 3);
  const firstThu = new Date(Date.UTC(t.getUTCFullYear(), 0, 4));
  return `${t.getUTCFullYear()}-${Math.round((t - firstThu) / 604800000) + 1}`;
}

/**
 * @param {{workouts: Array, evaluations?: Array<{vdot, created_at}>, year: number}} p
 */
export function yearRecapData({ workouts, evaluations = [], year }) {
  const from = `${year}-01-01`;
  const to = `${year}-12-31`;
  const runs = (workouts || []).filter((w) => {
    const d = ymd(w.scheduled_date);
    return d >= from && d <= to && !NON_RUN.has(String(w.type || "").toLowerCase()) && realKm(w) != null;
  });
  const km = runs.reduce((s, w) => s + realKm(w), 0);
  const minutes = runs.reduce((s, w) => s + (realMin(w) || 0), 0);
  const byMonth = Array(12).fill(0);
  for (const w of runs) byMonth[Number(ymd(w.scheduled_date).slice(5, 7)) - 1] += realKm(w);
  const bestMonthIdx = byMonth.reduce((b, v, i) => (v > byMonth[b] ? i : b), 0);
  const weeks = [...new Set(runs.map((w) => isoWeek(ymd(w.scheduled_date))))].sort((a, b) => {
    const [ya, wa] = a.split("-").map(Number);
    const [yb, wb] = b.split("-").map(Number);
    return ya - yb || wa - wb;
  });
  let streak = 0;
  let cur = 0;
  let prev = null;
  for (const k of weeks) {
    const [y, w] = k.split("-").map(Number);
    if (prev && ((prev[0] === y && w === prev[1] + 1) || (y === prev[0] + 1 && w === 1 && prev[1] >= 52))) cur += 1;
    else cur = 1;
    streak = Math.max(streak, cur);
    prev = [y, w];
  }
  const longest = runs.reduce((b, w) => (realKm(w) > (b ? realKm(b) : 0) ? w : b), null);
  const fastestOf = (minKm) => {
    const c = runs.filter((w) => realKm(w) >= minKm && paceOf(w));
    return c.length ? Math.min(...c.map(paceOf)) : null;
  };
  const ev = (evaluations || [])
    .filter((e) => pos(e.vdot) && String(e.created_at || e.test_date || "").slice(0, 4) === String(year))
    .sort((a, b) => String(a.created_at).localeCompare(String(b.created_at)));
  return {
    year,
    runs: runs.length,
    km: Math.round(km),
    hours: Math.round(minutes / 60),
    bestMonth: byMonth[bestMonthIdx] > 0 ? { name: MESES[bestMonthIdx], km: Math.round(byMonth[bestMonthIdx]) } : null,
    byMonth: byMonth.map((v) => Math.round(v)),
    activeWeeks: weeks.length,
    streakWeeks: streak,
    longestKm: longest ? Math.round(realKm(longest) * 10) / 10 : null,
    fastest5: fastestOf(5),
    fastest10: fastestOf(10),
    vdotFrom: ev.length ? Math.round(pos(ev[0].vdot) * 10) / 10 : null,
    vdotTo: ev.length ? Math.round(pos(ev[ev.length - 1].vdot) * 10) / 10 : null,
  };
}

const fmtPace = (s) => (s ? `${Math.floor(s / 60)}:${String(Math.round(s % 60)).padStart(2, "0")}/km` : null);
const fmtNum = (n) => String(n).replace(".", ",");

export function drawYearRecapCard(canvas, d, { athleteName = "" } = {}) {
  canvas.width = SHARE_W;
  canvas.height = SHARE_H;
  const ctx = canvas.getContext("2d");
  const F = (w, s) => `${w} ${s}px "Plus Jakarta Sans", system-ui, sans-serif`;
  ctx.fillStyle = "#0d1f38";
  ctx.fillRect(0, 0, SHARE_W, SHARE_H);
  const glow = ctx.createRadialGradient(900, 140, 20, 900, 140, 760);
  glow.addColorStop(0, "rgba(234,88,12,.5)");
  glow.addColorStop(1, "rgba(234,88,12,0)");
  ctx.fillStyle = glow;
  ctx.fillRect(0, 0, SHARE_W, SHARE_H);

  const X = 90;
  ctx.fillStyle = "#ff8a3d";
  ctx.font = F(800, 36);
  ctx.fillText(`MI ${d.year} CORRIENDO`, X, 150);
  ctx.fillStyle = "#fff";
  ctx.font = F(900, 250);
  ctx.fillText(String(d.km), X - 8, 400);
  const w = ctx.measureText(String(d.km)).width;
  ctx.fillStyle = "#ff8a3d";
  ctx.font = F(800, 80);
  ctx.fillText("km", X + w + 12, 400);

  const row1 = [["Entrenos", String(d.runs)], ["Horas", String(d.hours)], ["Semanas activas", String(d.activeWeeks)]];
  const colW = (SHARE_W - 2 * X) / 3;
  row1.forEach(([k, v], i) => {
    ctx.fillStyle = "rgba(248,250,252,.6)";
    ctx.font = F(700, 28);
    ctx.fillText(k, X + i * colW, 490);
    ctx.fillStyle = "#f8fafc";
    ctx.font = F(900, 64);
    ctx.fillText(v, X + i * colW, 560);
  });

  // Barras por mes
  const top = 620;
  const h = 200;
  const max = Math.max(1, ...d.byMonth);
  const bw = (SHARE_W - 2 * X - 11 * 14) / 12;
  d.byMonth.forEach((v, i) => {
    const bh = Math.max(6, (h * v) / max);
    const x = X + i * (bw + 14);
    ctx.fillStyle = d.bestMonth && v === Math.round(max) ? "#ff8a3d" : "rgba(255,255,255,.25)";
    ctx.beginPath();
    ctx.roundRect ? ctx.roundRect(x, top + h - bh, bw, bh, 8) : ctx.rect(x, top + h - bh, bw, bh);
    ctx.fill();
    ctx.fillStyle = "rgba(248,250,252,.55)";
    ctx.font = F(700, 22);
    ctx.textAlign = "center";
    ctx.fillText("EFMAMJJASOND"[i], x + bw / 2, top + h + 34);
    ctx.textAlign = "left";
  });

  const facts = [
    d.bestMonth ? ["Mejor mes", `${d.bestMonth.name} · ${d.bestMonth.km} km`] : null,
    d.longestKm ? ["Entreno más largo", `${fmtNum(d.longestKm)} km`] : null,
    d.fastest10 ? ["Ritmo más rápido en 10K+", fmtPace(d.fastest10)] : d.fastest5 ? ["Ritmo más rápido en 5K+", fmtPace(d.fastest5)] : null,
    d.streakWeeks >= 2 ? ["Racha", `${d.streakWeeks} semanas seguidas`] : null,
    d.vdotFrom && d.vdotTo && d.vdotTo !== d.vdotFrom ? ["VDOT", `${fmtNum(d.vdotFrom)} → ${fmtNum(d.vdotTo)}`] : null,
  ].filter(Boolean).slice(0, 4);
  facts.forEach(([k, v], i) => {
    const y = 930 + i * 78;
    ctx.fillStyle = "rgba(248,250,252,.65)";
    ctx.font = F(700, 30);
    ctx.fillText(k, X, y);
    ctx.fillStyle = "#f8fafc";
    ctx.font = F(800, 36);
    ctx.textAlign = "right";
    ctx.fillText(v, SHARE_W - X, y);
    ctx.textAlign = "left";
  });

  ctx.fillStyle = "rgba(248,250,252,.85)";
  ctx.font = F(700, 34);
  if (athleteName) ctx.fillText(athleteName, X, SHARE_H - 110);
  ctx.font = F(900, 36);
  let bx = X;
  for (const [t, c] of [["RUNNING", "#f8fafc"], ["APEX", "#ff8a3d"], ["FLOW", "#f8fafc"]]) {
    ctx.fillStyle = c;
    ctx.fillText(t, bx, SHARE_H - 60);
    bx += ctx.measureText(t).width;
  }
  return canvas;
}

/** ¿Mostrar el resumen? Diciembre del año o enero siguiente. */
export function recapYearFor(date = new Date()) {
  const m = date.getMonth();
  if (m === 11) return date.getFullYear();
  if (m === 0) return date.getFullYear() - 1;
  return null;
}
