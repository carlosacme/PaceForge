import test from "node:test";
import assert from "node:assert/strict";
import { analyzeRunningForm, angleAt, footContacts, runDirection, reportToMessage, LM } from "./runningForm.js";
import { EXERCISE_BY_ID } from "./exercises/catalog.js";

const rad = (d) => (d * Math.PI) / 180;
/** Corredor sintético de perfil: dir 1 = hacia la derecha. */
function synth({ dir = 1, lean = 7, reach = 0, bounce = 0.012, cadence = 176, elbow = 90, secs = 6, fps = 30 } = {}) {
  const frames = [];
  const stepHz = cadence / 60; const cycHz = stepHz / 2;
  const thigh = 0.12; const shin = 0.12; const torso = 0.15;
  for (let i = 0; i < secs * fps; i += 1) {
    const t = i / fps;
    const lm = Array.from({ length: 33 }, () => ({ x: 0.5, y: 0.5, visibility: 0.9 }));
    const hip = { x: 0.5, y: 0.5 - bounce * Math.cos(2 * Math.PI * stepHz * t) / 2 };
    const sh = { x: hip.x + dir * torso * Math.sin(rad(lean)), y: hip.y - torso * Math.cos(rad(lean)) };
    lm[LM.lHip] = { ...hip, visibility: 0.95 }; lm[LM.rHip] = { ...hip, visibility: 0.6 };
    lm[LM.lShoulder] = { ...sh, visibility: 0.95 }; lm[LM.rShoulder] = { ...sh, visibility: 0.6 };
    const head = { x: sh.x + dir * 0.02, y: sh.y - 0.06 };
    lm[LM.nose] = { x: head.x + dir * 0.03, y: head.y };
    lm[LM.lEar] = { ...head }; lm[LM.rEar] = { ...head };
    for (const [side, ph0] of [["l", 0], ["r", Math.PI]]) {
      const ph = 2 * Math.PI * cycHz * t + ph0;
      const a = rad(reach + 28 * Math.cos(ph));
      const k = rad(18 + 55 * Math.max(0, Math.sin(ph)));
      const knee = { x: hip.x + dir * thigh * Math.sin(a), y: hip.y + thigh * Math.cos(a) };
      const ankle = { x: knee.x + dir * shin * Math.sin(a - k), y: knee.y + shin * Math.cos(a - k) };
      const e = rad(-25 * Math.cos(ph + Math.PI));
      const el = { x: sh.x + dir * 0.09 * Math.sin(e), y: sh.y + 0.09 * Math.cos(e) };
      const wr = { x: el.x + dir * 0.08 * Math.sin(e + rad(180 - elbow)), y: el.y + 0.08 * Math.cos(e + rad(180 - elbow)) };
      const vis = side === "l" ? 0.95 : 0.6;
      lm[side === "l" ? LM.lKnee : LM.rKnee] = { ...knee, visibility: vis };
      lm[side === "l" ? LM.lAnkle : LM.rAnkle] = { ...ankle, visibility: vis };
      lm[side === "l" ? LM.lElbow : LM.rElbow] = { ...el, visibility: vis };
      lm[side === "l" ? LM.lWrist : LM.rWrist] = { ...wr, visibility: vis };
    }
    frames.push({ t, lm });
  }
  return frames;
}

test("ángulo básico", () => {
  assert.equal(Math.round(angleAt({ x: 0, y: 0 }, { x: 0, y: 1 }, { x: 1, y: 1 })), 90);
});

test("dirección y apoyos", () => {
  assert.equal(runDirection(synth({ dir: 1 })), 1);
  assert.equal(runDirection(synth({ dir: -1 })), -1);
  const c = footContacts(synth({ cadence: 180, secs: 4 }), "l");
  assert.ok(c.length >= 5 && c.length <= 7, `apoyos ${c.length}`);
});

test("corredor eficiente: cadencia, tronco y brazos bien; dirección no cambia el resultado", () => {
  for (const dir of [1, -1]) {
    const r = analyzeRunningForm(synth({ dir }));
    assert.ok(r);
    assert.ok(Math.abs(r.raw.cadence - 176) <= 6, `cadencia ${r.raw.cadence}`);
    assert.ok(Math.abs(r.raw.trunkLean - 7) <= 1.5, `tronco ${r.raw.trunkLean}`);
    assert.equal(r.metrics.find((m) => m.id === "lean").status, "good");
    assert.equal(r.metrics.find((m) => m.id === "cadence").status, "good");
  }
});

test("sobrezancada, rebote y tronco atrás se detectan y sugieren ejercicios reales", () => {
  const good = analyzeRunningForm(synth({}));
  const bad = analyzeRunningForm(synth({ reach: 22, bounce: 0.04, lean: -3, cadence: 150 }));
  assert.ok(bad.raw.overstrideRatio > good.raw.overstrideRatio);
  assert.ok(bad.raw.oscCm > good.raw.oscCm);
  assert.notEqual(bad.metrics.find((m) => m.id === "lean").status, "good");
  assert.notEqual(bad.metrics.find((m) => m.id === "osc").status, "good");
  assert.ok(bad.score < good.score);
  assert.ok(bad.exerciseIds.length > 0);
  for (const id of bad.exerciseIds) assert.ok(EXERCISE_BY_ID[id], id);
  const msg = reportToMessage(bad, (id) => EXERCISE_BY_ID[id].name);
  assert.match(msg, /Análisis de técnica/);
});

test("sin cuerpo detectado: null", () => {
  assert.equal(analyzeRunningForm([]), null);
  assert.equal(analyzeRunningForm([{ t: 0, lm: [] }]), null);
});
