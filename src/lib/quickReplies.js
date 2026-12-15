/**
 * Respuestas rápidas del coach en el chat. Las predeterminadas usan {nombre}
 * (primer nombre del atleta); las propias se guardan en este dispositivo.
 */
export const QUICK_REPLIES_KEY = "raf_quick_replies";

export const DEFAULT_QUICK_REPLIES = [
  "¡Buen trabajo, {nombre}! 💪",
  "Mañana descansa y recupera.",
  "¿Cómo te sentiste en las series?",
  "Mantén el ritmo suave de verdad, sin apurarte.",
  "Hidrátate bien y duerme temprano hoy.",
  "Te ajusto el plan de la semana.",
];

export function firstName(name) {
  return String(name || "").trim().split(/\s+/)[0] || "";
}

/** Sustituye {nombre}; sin nombre quita la coma colgante. */
export function fillQuickReply(text, athleteName) {
  const n = firstName(athleteName);
  if (n) return String(text).replace(/\{nombre\}/g, n);
  return String(text).replace(/,?\s*\{nombre\}/g, "").replace(/\s+([!?.])/g, "$1");
}

export function loadCustomQuickReplies(storage = globalThis.localStorage) {
  try {
    const arr = JSON.parse(storage?.getItem(QUICK_REPLIES_KEY) || "[]");
    return Array.isArray(arr) ? arr.filter((x) => typeof x === "string" && x.trim()).slice(0, 12) : [];
  } catch {
    return [];
  }
}

export function saveCustomQuickReplies(list, storage = globalThis.localStorage) {
  const clean = [...new Set((list || []).map((x) => String(x).trim()).filter(Boolean))].slice(0, 12);
  try {
    storage?.setItem(QUICK_REPLIES_KEY, JSON.stringify(clean));
  } catch {
    /* sin almacenamiento */
  }
  return clean;
}
