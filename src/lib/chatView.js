/** Arma la conversación para pintarla: separadores por día y mensajes seguidos agrupados. */
import { parseUtcTimestamp } from "../components/shared/appShared";

const MONTHS = ["ene", "feb", "mar", "abr", "may", "jun", "jul", "ago", "sep", "oct", "nov", "dic"];
const GROUP_MS = 5 * 60 * 1000;
const dayKey = (d) => `${d.getFullYear()}-${d.getMonth()}-${d.getDate()}`;
const pad2 = (n) => String(n).padStart(2, "0");

export function dayLabel(d, now = new Date()) {
  if (dayKey(d) === dayKey(now)) return "Hoy";
  if (dayKey(d) === dayKey(new Date(now.getFullYear(), now.getMonth(), now.getDate() - 1))) return "Ayer";
  const base = `${d.getDate()} ${MONTHS[d.getMonth()]}`;
  return d.getFullYear() === now.getFullYear() ? base : `${base} ${d.getFullYear()}`;
}

export function chatRows(messages, now = new Date()) {
  const rows = [];
  let lastDay = null;
  let prev = null;
  for (const m of messages || []) {
    const d = parseUtcTimestamp(m.created_at);
    const day = d ? dayKey(d) : lastDay;
    if (d && day !== lastDay) {
      rows.push({ type: "day", key: `day-${day}`, label: dayLabel(d, now) });
      prev = null;
    }
    lastDay = day;
    const joined = Boolean(prev && d && prev.role === m.sender_role && d - prev.at < GROUP_MS);
    if (joined) rows[rows.length - 1].last = false;
    rows.push({ type: "msg", key: String(m.id), m, joined, last: true, time: d ? `${pad2(d.getHours())}:${pad2(d.getMinutes())}` : "" });
    prev = d ? { role: m.sender_role, at: d } : null;
  }
  return rows;
}
