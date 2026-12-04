import { test } from "node:test";
import assert from "node:assert/strict";
import {
  ICU_DISCONNECT_URL,
  PENDING_REVOCATION_STATUS,
  connectionAllowsApiUse,
  disconnectOutcome,
  persistDisconnect,
  retryPendingRevocations,
  revokeOauthGrant,
  revokeOwnedConnections,
} from "./icuRevoke.js";
import { runWatchSyncBackfill } from "./watchSyncBackfill.js";

const TOKEN = "test-token";

function oauthConn(overrides = {}) {
  return {
    id: 7,
    athlete_id: 85,
    provider: "intervals_icu",
    status: "active",
    auth_type: "oauth",
    access_token: TOKEN,
    ...overrides,
  };
}

test("revocación exitosa llama DELETE disconnect-app y permite borrar la fila", async () => {
  const calls = [];
  const result = await revokeOauthGrant(oauthConn(), async (url, init) => {
    calls.push({ url, method: init.method, authorization: init.headers.Authorization });
    return { ok: true, status: 204 };
  });
  assert.equal(result.ok, true);
  assert.equal(result.remote, true);
  assert.deepEqual(calls, [{
    url: ICU_DISCONNECT_URL,
    method: "DELETE",
    authorization: `Bearer ${TOKEN}`,
  }]);
  assert.equal(ICU_DISCONNECT_URL, "https://intervals.icu/api/v1/disconnect-app");
  const outcome = disconnectOutcome(result);
  assert.equal(outcome.deleteRow, true);

  const removed = [];
  const settled = await persistDisconnect(oauthConn(), {
    revoke: async () => result,
    removeRow: async (conn) => { removed.push(conn.id); },
    markPending: async () => { throw new Error("no debía marcar pendiente"); },
  });
  assert.equal(settled.deleted, true);
  assert.deepEqual(removed, [7]);
  assert.equal(connectionAllowsApiUse(null), false);
});

test("revocación fallida no borra la fila y deja pending_revocation", async () => {
  const result = await revokeOauthGrant(oauthConn(), async () => ({ ok: false, status: 502 }));
  assert.equal(result.ok, false);
  assert.equal(result.reason, "icu 502");
  assert.equal(result.reason.includes(TOKEN), false);

  const network = await revokeOauthGrant(oauthConn(), async () => {
    throw new Error("ECONNRESET");
  });
  assert.equal(network.ok, false);
  assert.equal(network.reason, "network");

  const notFound = await revokeOauthGrant(oauthConn(), async () => ({ ok: false, status: 404 }));
  assert.equal(notFound.ok, false);

  const outcome = disconnectOutcome(result);
  assert.equal(outcome.deleteRow, false);
  assert.equal(outcome.status, PENDING_REVOCATION_STATUS);
  assert.equal(outcome.last_error.includes(TOKEN), false);

  const marked = [];
  const settled = await persistDisconnect(oauthConn(), {
    revoke: async () => result,
    removeRow: async () => { throw new Error("no debía borrar"); },
    markPending: async (conn, out) => { marked.push({ id: conn.id, status: out.status, last_error: out.last_error }); },
  });
  assert.equal(settled.deleted, false);
  assert.equal(settled.status, PENDING_REVOCATION_STATUS);
  assert.deepEqual(marked, [{ id: 7, status: PENDING_REVOCATION_STATUS, last_error: "icu 502" }]);
  assert.equal(connectionAllowsApiUse({ status: PENDING_REVOCATION_STATUS, access_token: TOKEN }), false);
});

test("401 y 403 cierran la revocación; una API key no llama a disconnect-app", async () => {
  const denied = await revokeOauthGrant(oauthConn(), async () => ({ ok: false, status: 401 }));
  assert.equal(denied.ok, true);
  assert.equal(denied.reason, "already_revoked");
  assert.equal(disconnectOutcome(denied).deleteRow, true);

  const forbidden = await revokeOauthGrant(oauthConn(), async () => ({ ok: false, status: 403 }));
  assert.equal(forbidden.ok, true);

  let called = false;
  const apiKey = await revokeOauthGrant(
    { auth_type: "api_key", api_key: "should-not-be-sent", status: "active" },
    async () => { called = true; return { ok: true, status: 204 }; },
  );
  assert.equal(called, false);
  assert.equal(apiKey.remote, false);
  assert.equal(disconnectOutcome(apiKey).deleteRow, true);
});

test("borrar cuenta revoca todas las conexiones antes de seguir, y se detiene si alguna queda pendiente", async () => {
  const order = [];
  const connections = [oauthConn({ id: 1 }), oauthConn({ id: 2 })];
  const first = await revokeOwnedConnections(connections, async (conn) => {
    order.push(`revoke:${conn.id}`);
    if (conn.id === 2) return { deleted: false, status: PENDING_REVOCATION_STATUS };
    order.push(`delete:${conn.id}`);
    return { deleted: true };
  });
  assert.equal(first.ok, false);
  assert.equal(first.revoked, 1);
  assert.equal(first.pending, 1);
  assert.deepEqual(order, ["revoke:1", "delete:1", "revoke:2"]);

  const second = await revokeOwnedConnections([oauthConn({ id: 3 })], async (conn) => {
    order.push(`revoke:${conn.id}`);
    order.push(`delete:${conn.id}`);
    return { deleted: true };
  });
  assert.equal(second.ok, true);
  assert.deepEqual(order.slice(3), ["revoke:3", "delete:3"]);
});

test("el backfill diario no usa una conexión pending_revocation", async (t) => {
  const prevFetch = globalThis.fetch;
  t.after(() => { globalThis.fetch = prevFetch; });
  globalThis.fetch = async () => {
    throw new Error("no debía llamar a intervals.icu");
  };

  function fakeSupabase(connections) {
    return {
      from(table) {
        const state = { table, filters: [] };
        const api = {
          select() { return api; },
          eq(col, val) { state.filters.push({ col, val }); return api; },
          not() { return api; },
          in() { return api; },
          order() { return api; },
          then(resolve) {
            let rows = [];
            if (state.table === "workouts") {
              rows = [{
                id: 1,
                athlete_id: 85,
                title: "Rodaje",
                type: "easy",
                structure: [{ phase: "Run", duration: "30 min", pace: "5:30" }],
                total_km: 5,
                duration_min: 30,
                done: false,
                scheduled_date: "2026-09-10",
              }];
            }
            if (state.table === "device_connections") rows = connections;
            for (const f of state.filters) {
              if (f.col) rows = rows.filter((r) => r[f.col] === f.val);
            }
            resolve({ data: rows, error: null });
          },
        };
        return api;
      },
    };
  }

  const result = await runWatchSyncBackfill({
    supabase: fakeSupabase([oauthConn({ status: PENDING_REVOCATION_STATUS })]),
    todayYmd: "2026-09-11",
    dry: true,
  });
  assert.equal(result.icuCalls, 0);
  assert.equal(result.candidates, 0);
});

test("el reintento del cron borra la fila si disconnect-app responde 2xx y la conserva si falla", async () => {
  const rows = [oauthConn({ status: PENDING_REVOCATION_STATUS })];
  function fakeSupabase() {
    return {
      from() {
        const state = { op: "select", filters: [], patch: null };
        const api = {
          select() { state.op = "select"; return api; },
          update(patch) { state.op = "update"; state.patch = patch; return api; },
          delete() { state.op = "delete"; return api; },
          eq(col, val) { state.filters.push({ col, val }); return api; },
          then(resolve) {
            const matched = () => rows.filter((r) => state.filters.every((f) => r[f.col] === f.val));
            if (state.op === "select") resolve({ data: matched().map((r) => ({ ...r })), error: null });
            else if (state.op === "delete") {
              for (const row of matched()) {
                const i = rows.findIndex((r) => r.id === row.id);
                if (i >= 0) rows.splice(i, 1);
              }
              resolve({ error: null });
            } else {
              for (const row of matched()) Object.assign(row, state.patch);
              resolve({ error: null });
            }
          },
        };
        return api;
      },
    };
  }

  const failed = await retryPendingRevocations({
    supabase: fakeSupabase(),
    revoke: async () => ({ ok: false, remote: true, reason: "icu 503" }),
  });
  assert.equal(failed.revoked, 0);
  assert.equal(failed.stillPending, 1);
  assert.equal(rows[0].status, PENDING_REVOCATION_STATUS);
  assert.equal(rows[0].last_error, "icu 503");

  const ok = await retryPendingRevocations({
    supabase: fakeSupabase(),
    revoke: async () => ({ ok: true, remote: true, status: 204 }),
  });
  assert.equal(ok.revoked, 1);
  assert.equal(rows.length, 0);
});
