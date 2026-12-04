/**
 * Revocación del permiso OAuth de intervals.icu.
 *
 * Fuente: David, «Intervals.icu OAuth support», sección «Revoking An Access Token»
 * https://forum.intervals.icu/t/intervals-icu-oauth-support/2759
 *
 *   DELETE https://intervals.icu/api/v1/disconnect-app
 *   Authorization: Bearer <access_token>
 *
 * Corta la entrega de webhooks de ese atleta. intervals.icu no emite refresh
 * token. No hay un endpoint documentado para revocar una API key personal:
 * el atleta la borra o la regenera en Settings. No inventamos esa llamada.
 *
 * Estado local `pending_revocation` (columna `status`, text, sin CHECK):
 * la revocación remota falló en este intento. La fila NO se borra. El token
 * no se usa para backfill, pull, laps, mapa, push ni webhook. Un reintento
 * (otro disconnect, el borrado de cuenta, o el cron watch-sync) vuelve a
 * llamar a disconnect-app y, si responde 2xx, borra la fila.
 *
 * 401 y 403 se tratan como permiso ya rechazado: reintentar no puede
 * recuperar el acceso y dejar la fila bloquearía el borrado de cuenta.
 * Cualquier otra respuesta no exitosa, incluido 404, deja la fila pendiente.
 */
import { ICU_BASE } from "./icuClient.js";

export const PENDING_REVOCATION_STATUS = "pending_revocation";

export const ICU_DISCONNECT_URL = `${ICU_BASE}/disconnect-app`;

export function connectionAllowsApiUse(conn) {
  return Boolean(conn) && conn.status === "active";
}

export function disconnectOutcome(result) {
  if (result?.ok) {
    return { deleteRow: true, status: null, last_error: null };
  }
  const reason = String(result?.reason || "revoke_failed").slice(0, 200);
  return {
    deleteRow: false,
    status: PENDING_REVOCATION_STATUS,
    last_error: reason,
  };
}

/**
 * @param {object} conn fila device_connections
 * @param {typeof fetch} [fetchImpl]
 * @returns {Promise<{ok: boolean, remote: boolean, status?: number, reason?: string}>}
 */
export async function revokeOauthGrant(conn, fetchImpl = fetch) {
  if (conn?.auth_type !== "oauth" || !conn.access_token) {
    return { ok: true, remote: false, reason: "no_oauth_token" };
  }
  let response;
  try {
    response = await fetchImpl(ICU_DISCONNECT_URL, {
      method: "DELETE",
      headers: { Authorization: `Bearer ${conn.access_token}` },
    });
  } catch {
    return { ok: false, remote: true, reason: "network" };
  }
  const status = Number(response?.status);
  if (response?.ok) {
    return { ok: true, remote: true, status };
  }
  if (status === 401 || status === 403) {
    return { ok: true, remote: true, status, reason: "already_revoked" };
  }
  return { ok: false, remote: true, status, reason: `icu ${status || "error"}` };
}

/**
 * Aplica el resultado: borra la fila solo si la revocación quedó cerrada.
 * Si falla, marca pending_revocation y conserva el token para el reintento.
 */
export async function persistDisconnect(conn, { revoke, removeRow, markPending }) {
  const result = await revoke(conn);
  const outcome = disconnectOutcome(result);
  if (outcome.deleteRow) {
    await removeRow(conn);
    return { deleted: true, status: null, last_error: null, remote: Boolean(result?.remote) };
  }
  await markPending(conn, outcome);
  return {
    deleted: false,
    status: outcome.status,
    last_error: outcome.last_error,
    remote: Boolean(result?.remote),
  };
}

export async function revokeOwnedConnections(connections, persist) {
  let revoked = 0;
  let pending = 0;
  for (const conn of connections || []) {
    const settled = await persist(conn);
    if (settled?.deleted) revoked += 1;
    else pending += 1;
  }
  return { ok: pending === 0, revoked, pending };
}

/**
 * Reintento del cron. Solo toca filas pending_revocation y solo llama a
 * disconnect-app. No lee actividades.
 */
export async function retryPendingRevocations({ supabase, dry = false, revoke = revokeOauthGrant } = {}) {
  const { data, error } = await supabase
    .from("device_connections")
    .select("id,athlete_id,provider,status,auth_type,access_token")
    .eq("provider", "intervals_icu")
    .eq("status", PENDING_REVOCATION_STATUS);
  if (error) throw error;
  const rows = data || [];
  if (dry) {
    return { ok: true, dry: true, pending: rows.length, revoked: 0, stillPending: rows.length };
  }
  let revoked = 0;
  let stillPending = 0;
  for (const conn of rows) {
    const settled = await persistDisconnect(conn, {
      revoke: (row) => revoke(row),
      removeRow: async (row) => {
        const del = await supabase.from("device_connections").delete().eq("id", row.id);
        if (del.error) throw del.error;
      },
      markPending: async (row, outcome) => {
        const upd = await supabase.from("device_connections").update({
          status: outcome.status,
          last_error: outcome.last_error,
          updated_at: new Date().toISOString(),
        }).eq("id", row.id);
        if (upd.error) throw upd.error;
      },
    });
    if (settled.deleted) revoked += 1;
    else stillPending += 1;
  }
  return { ok: true, dry: false, pending: rows.length, revoked, stillPending };
}
