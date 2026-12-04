import { test } from "node:test";
import assert from "node:assert/strict";
import { deleteOwnAccountFlow } from "./deleteOwnAccount.js";

test("borrar cuenta no llama al RPC si la revocación de intervals.icu falla", async () => {
  const calls = [];
  await assert.rejects(
    () => deleteOwnAccountFlow({
      prepare: async () => {
        calls.push("prepare");
        return { ok: false, error: "pendiente" };
      },
      rpc: async () => {
        calls.push("rpc");
        return { data: { ok: true }, error: null };
      },
      signOut: async () => {
        calls.push("signOut");
        return { error: null };
      },
    }),
    /pendiente/,
  );
  assert.deepEqual(calls, ["prepare"]);
});

test("borrar cuenta ejecuta la revocación y solo después el RPC", async () => {
  const calls = [];
  const out = await deleteOwnAccountFlow({
    prepare: async () => {
      calls.push("prepare");
      return { ok: true, revoked: 1 };
    },
    rpc: async () => {
      calls.push("rpc");
      return { data: { ok: true }, error: null };
    },
    remember: () => { calls.push("remember"); },
    signOut: async () => {
      calls.push("signOut");
      return { error: null };
    },
  });
  assert.equal(out.ok, true);
  assert.deepEqual(calls, ["prepare", "rpc", "remember", "signOut"]);
});
