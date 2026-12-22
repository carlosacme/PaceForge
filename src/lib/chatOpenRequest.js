/**
 * Pedido de abrir el chat de un atleta desde otra pantalla (bandeja del panel,
 * toque en una notificación). La ficha puede no estar montada todavía, así que
 * el pedido queda pendiente hasta que alguien lo consuma.
 */
let pendingAthleteId = null;
const listeners = new Set();

export function requestChatOpen(athleteId) {
  if (athleteId == null || athleteId === "") return;
  pendingAthleteId = String(athleteId);
  listeners.forEach((fn) => fn());
}

/** true una sola vez, y solo si el pedido era para este atleta. */
export function consumeChatOpen(athleteId) {
  if (pendingAthleteId == null || String(athleteId ?? "") !== pendingAthleteId) return false;
  pendingAthleteId = null;
  return true;
}

export function subscribeChatOpen(fn) {
  listeners.add(fn);
  return () => { listeners.delete(fn); };
}
