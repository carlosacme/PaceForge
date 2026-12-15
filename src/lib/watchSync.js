/**
 * src/lib/watchSync.js
 * -----------------------------------------------------------
 * Estado "en el reloj / por enviar" de un entreno.
 *
 * El servidor (api/integrations.js pushWorkouts) guarda en cada
 * envío aceptado watch_pushed_at y watch_pushed_sig = firma de
 * lo que mandó. La UI recalcula la firma de la fila actual: si
 * no coincide, el entreno se editó después y hay que reenviarlo.
 *
 * Lo usan servidor y cliente: sin imports de React ni de red.
 * -----------------------------------------------------------
 */
import { readStructure } from "./workoutStructure.js";

/** JSON con claves ordenadas: jsonb y el estado local pueden diferir en orden. */
function stableStringify(v) {
  if (Array.isArray(v)) return `[${v.map(stableStringify).join(",")}]`;
  if (v && typeof v === "object") {
    return `{${Object.keys(v).sort().filter((k) => v[k] !== undefined).map((k) => `${JSON.stringify(k)}:${stableStringify(v[k])}`).join(",")}}`;
  }
  return JSON.stringify(v ?? null);
}

/** FNV-1a 32 bits en hex: corto y suficiente para detectar cambios. */
function fnv1a(str) {
  let h = 0x811c9dc5;
  for (let i = 0; i < str.length; i++) {
    h ^= str.charCodeAt(i);
    h = Math.imul(h, 0x01000193) >>> 0;
  }
  return h.toString(16).padStart(8, "0");
}

/** Firma de lo que llega al reloj: fecha, título y estructura. */
export function workoutWatchSig(w) {
  const date = String(w?.scheduled_date || "").slice(0, 10);
  const title = String(w?.title || "").trim();
  return `v1:${fnv1a(stableStringify([date, title, readStructure(w)]))}`;
}

/**
 * @returns {"sent"|"stale"|"pending"|null}
 *   sent    enviado y sin cambios desde entonces
 *   stale   enviado, pero editado después (reenviar)
 *   pending de hoy en adelante y nunca enviado
 *   null    no aplica (hecho, pasado, sin fecha o sin reloj conectado)
 */
export function watchSyncStatus(w, { connected = true, todayYmd } = {}) {
  if (!connected || !w || w.done) return null;
  const d = String(w.scheduled_date || "").slice(0, 10);
  if (!d || (todayYmd && d < todayYmd)) return null;
  if (!w.watch_pushed_at) return "pending";
  return w.watch_pushed_sig && w.watch_pushed_sig === workoutWatchSig(w) ? "sent" : "stale";
}

export const WATCH_STATUS_UI = {
  sent: { label: "En el reloj", fg: "#047857", bg: "#ecfdf5" },
  stale: { label: "Editado · reenviar", fg: "#b45309", bg: "#fffbeb" },
  pending: { label: "Por enviar", fg: "#475569", bg: "#f1f5f9" },
};
