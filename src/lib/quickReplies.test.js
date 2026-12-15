import { test } from "node:test";
import assert from "node:assert/strict";
import { fillQuickReply, loadCustomQuickReplies, saveCustomQuickReplies, firstName } from "./quickReplies.js";

const mem = () => { const m = {}; return { getItem: (k) => m[k] ?? null, setItem: (k, v) => { m[k] = v; } }; };

test("fillQuickReply usa el primer nombre", () => {
  assert.equal(fillQuickReply("¡Buen trabajo, {nombre}! 💪", "Julio Santana"), "¡Buen trabajo, Julio! 💪");
  assert.equal(firstName("  Alfonso Castro Diago "), "Alfonso");
});

test("sin nombre no deja coma colgante", () => {
  assert.equal(fillQuickReply("¡Buen trabajo, {nombre}! 💪", ""), "¡Buen trabajo! 💪");
});

test("propias: guarda sin duplicados ni vacíos y lee de vuelta", () => {
  const s = mem();
  assert.deepEqual(saveCustomQuickReplies(["Hola", " Hola ", "", "Vamos"], s), ["Hola", "Vamos"]);
  assert.deepEqual(loadCustomQuickReplies(s), ["Hola", "Vamos"]);
  assert.deepEqual(loadCustomQuickReplies({ getItem: () => "no-json" }), []);
});
