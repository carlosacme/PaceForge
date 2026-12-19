/**
 * Calendario del atleta en formato iCalendar (.ics) para suscribirse desde
 * Google Calendar, el iPhone u Outlook. Puro: se prueba en node.
 *
 * El enlace lleva un token firmado (HMAC) con el id del atleta: no hace falta
 * guardar nada en la base de datos y nadie puede adivinar el de otro atleta.
 */
import crypto from "crypto";
import { Buffer } from "buffer";
import { getWorkoutDetailGroups } from "../src/lib/intervals.js";

const TOKEN_V = "v1";

export function icsToken(athleteId, secret) {
  const sig = crypto.createHmac("sha256", String(secret)).update(`ics:${TOKEN_V}:${athleteId}`).digest("base64url").slice(0, 24);
  return `${athleteId}.${sig}`;
}

/** Devuelve el id del atleta si el token es válido; si no, null. */
export function verifyIcsToken(token, secret) {
  const m = String(token || "").match(/^(\d{1,12})\.([A-Za-z0-9_-]{24})$/);
  if (!m) return null;
  const expected = icsToken(m[1], secret);
  const a = Buffer.from(expected);
  const b = Buffer.from(String(token));
  if (a.length !== b.length || !crypto.timingSafeEqual(a, b)) return null;
  return m[1];
}

/** Escapa texto según RFC 5545. */
const esc = (s) => String(s ?? "").replace(/\\/g, "\\\\").replace(/;/g, "\\;").replace(/,/g, "\\,").replace(/\r?\n/g, "\\n");

/** Corta líneas a 75 octetos (RFC 5545) sin partir caracteres UTF-8. */
export function foldLine(line) {
  const enc = new TextEncoder();
  if (enc.encode(line).length <= 75) return line;
  const out = [];
  let cur = "";
  let limit = 75;
  for (const ch of line) {
    if (enc.encode(cur + ch).length > limit) {
      out.push(cur);
      cur = ch;
      limit = 74; // las continuaciones empiezan con un espacio
    } else cur += ch;
  }
  if (cur) out.push(cur);
  return out.join("\r\n ");
}

const ymd = (d) => String(d || "").slice(0, 10).replace(/-/g, "");
const nextDay = (d) => {
  const [y, m, dd] = String(d).slice(0, 10).split("-").map(Number);
  const t = new Date(Date.UTC(y, m - 1, dd + 1));
  return t.toISOString().slice(0, 10).replace(/-/g, "");
};
const stamp = (date) => date.toISOString().replace(/[-:]/g, "").replace(/\.\d{3}/, "");

function fmtSecs(secs) {
  const s = Math.round(Number(secs) || 0);
  if (!s) return "";
  if (s % 60 === 0) return `${s / 60} min`;
  return s < 60 ? `${s} s` : `${Math.floor(s / 60)}:${String(s % 60).padStart(2, "0")} min`;
}
function stepText(st) {
  const amount = st.distKm != null ? (st.distKm >= 1 ? `${Math.round(st.distKm * 100) / 100} km` : `${Math.round(st.distKm * 1000)} m`) : fmtSecs(st.secs);
  const pace = st.pace ? ` @ ${st.pace}/km` : "";
  return `${st.label || "Paso"} ${amount}${pace}`.trim();
}

/** Líneas legibles con los pasos del entreno. */
export function workoutStepLines(workout, vdot = 42.5) {
  let groups = [];
  try { groups = getWorkoutDetailGroups(workout, vdot).groups || []; } catch { groups = []; }
  return groups.map((g) => (g.type === "repeat"
    ? `${g.reps}× (${g.steps.map(stepText).join(" + ")})`
    : stepText(g.step)));
}

/**
 * @param {Array} workouts filas de workouts (scheduled_date, title, type, total_km, duration_min, structure, description, done)
 * @param {{athleteName?: string, appUrl?: string, now?: Date}} opts
 */
export function buildIcs(workouts, { athleteName = "", appUrl = "https://www.runningapexflow.com", now = new Date() } = {}) {
  const lines = [
    "BEGIN:VCALENDAR",
    "VERSION:2.0",
    "PRODID:-//RunningApexFlow//Plan de entrenamiento//ES",
    "CALSCALE:GREGORIAN",
    "METHOD:PUBLISH",
    `X-WR-CALNAME:${esc(athleteName ? `Entrenos · ${athleteName}` : "Mis entrenos · RunningApexFlow")}`,
    "X-WR-TIMEZONE:America/Bogota",
    "REFRESH-INTERVAL;VALUE=DURATION:PT6H",
    "X-PUBLISHED-TTL:PT6H",
  ];
  for (const w of workouts || []) {
    if (!w?.scheduled_date || !w?.id) continue;
    const km = Number(w.total_km) > 0 ? `${Math.round(Number(w.total_km) * 10) / 10} km` : "";
    const min = Number(w.duration_min) > 0 ? `≈ ${Math.round(Number(w.duration_min))} min` : "";
    const meta = [km, min].filter(Boolean).join(" · ");
    const steps = workoutStepLines(w, Number(w.generated_with_vdot) || 42.5);
    const desc = [
      meta,
      steps.length ? "" : null,
      ...steps.map((s) => `• ${s}`),
      w.description ? "" : null,
      w.description || null,
      "",
      `Ábrelo en la app: ${appUrl}`,
    ].filter((x) => x != null).join("\n");
    const summary = `${w.done ? "✓ " : "🏃 "}${w.title || "Entreno"}${km ? ` · ${km}` : ""}`;
    lines.push(
      "BEGIN:VEVENT",
      `UID:raf-workout-${w.id}@runningapexflow.com`,
      `DTSTAMP:${stamp(now)}`,
      `DTSTART;VALUE=DATE:${ymd(w.scheduled_date)}`,
      `DTEND;VALUE=DATE:${nextDay(w.scheduled_date)}`,
      `SUMMARY:${esc(summary)}`,
      `DESCRIPTION:${esc(desc)}`,
      "TRANSP:TRANSPARENT",
      `URL:${appUrl}`,
      "END:VEVENT",
    );
  }
  lines.push("END:VCALENDAR");
  return `${lines.map(foldLine).join("\r\n")}\r\n`;
}
