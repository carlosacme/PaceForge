import { test } from "node:test";
import assert from "node:assert/strict";
import { compareBlocks, UNGUIDED_MESSAGE } from "./blockComparison.js";
import {
  kindBadge,
  showsDelta,
  deltaDisplay,
  plannedObjectiveText,
  actualText,
  shouldShowKmSplits,
  isUnguidedComparison,
  blockStatusNote,
  extraLabel,
} from "./registroComparisonView.js";

const VDOT_PUSH = 43.37;

function lap({ t, d, hr = 140, type = "WORK" }) {
  return { moving_time: t, distance: d, average_heartrate: hr, type };
}

function test3kStructure() {
  const rec = {
    block_type: "Recuperación",
    description: "Rec 6:30-7:05/km",
    duration_min: "1",
    distance_km: "",
    target_pace: "6:30-7:05/km",
  };
  const fast = {
    block_type: "Intervalo",
    description: "activación R pace",
    duration_min: "1",
    distance_km: "",
    target_pace: "4:02-3:56",
  };
  return [
    { block_type: "Calentamiento", description: "WU", duration_min: "15", distance_km: "", target_pace: "6:24-5:49" },
    fast, rec, fast, rec, fast, rec, fast, rec,
    { block_type: "Recuperación", description: "Descanso 180s", duration_min: "3", distance_km: "", target_pace: "" },
    { block_type: "Intervalo", description: "3K all-out", duration_min: "", distance_km: "3", target_pace: "" },
    { block_type: "Enfriamiento", description: "CD", duration_min: "10", distance_km: "", target_pace: "6:24-5:49" },
  ];
}

function lapsOnePerBlock() {
  const pair = [
    lap({ t: 60, d: 250, hr: 150, type: "WORK" }),
    lap({ t: 60, d: 140, hr: 130, type: "RECOVERY" }),
  ];
  return [
    lap({ t: 900, d: 2400, hr: 128, type: "WORK" }),
    ...pair, ...pair, ...pair, ...pair,
    lap({ t: 180, d: 50, hr: 110, type: "RECOVERY" }),
    lap({ t: 752, d: 3000, hr: 155, type: "WORK" }),
    lap({ t: 598, d: 1820, hr: 140, type: "WORK" }),
  ];
}

test("TEST 3K 12 bloques: etiquetas RÁPIDO / RECUPERACIÓN / WU / CD", () => {
  const result = compareBlocks({
    structure: test3kStructure(),
    laps: lapsOnePerBlock(),
    vdot: VDOT_PUSH,
  });
  assert.equal(result.mode, "matched");
  assert.equal(result.blocks.length, 12);
  assert.equal(kindBadge(result.blocks[0]).text, "CALENTAMIENTO");
  assert.equal(kindBadge(result.blocks[1]).text, "RÁPIDO");
  assert.equal(kindBadge(result.blocks[2]).text, "RECUPERACIÓN");
  assert.equal(kindBadge(result.blocks[9]).text, "RECUPERACIÓN");
  assert.equal(kindBadge(result.blocks[10]).text, "RÁPIDO");
  assert.equal(kindBadge(result.blocks[11]).text, "ENFRIAMIENTO");
  assert.equal(kindBadge(result.blocks[1]).key, "fast");
  assert.equal(kindBadge(result.blocks[2]).key, "recovery");
  assert.notEqual(kindBadge(result.blocks[1]).bg, kindBadge(result.blocks[2]).bg);
  // Recuperaciones: Δ en gris (sin verde/naranja), con ritmo si hubo desplazamiento.
  assert.equal(deltaDisplay(result.blocks[2]).faster, null);
  assert.equal(deltaDisplay(result.blocks[9]).faster, null);
  assert.equal(showsDelta(result.blocks[9]), result.blocks[9].actual_dist_m >= 100 && result.blocks[9].delta_s != null);
  assert.equal(shouldShowKmSplits(result), false);
  assert.match(plannedObjectiveText(result.blocks[0]), /\/km/);
  assert.match(actualText(result.blocks[10]), /3\.00 km/);
});

test("rodaje 10 km: una fila RODAJE + km_splits visibles", () => {
  const result = compareBlocks({
    structure: [{ block_type: "Rodaje", distance_km: "10", target_pace: "6:24-5:49" }],
    laps: Array.from({ length: 10 }, () => lap({ t: 360, d: 1000 })),
    vdot: VDOT_PUSH,
  });
  assert.equal(result.blocks.length, 1);
  assert.equal(kindBadge(result.blocks[0]).text, "RODAJE");
  assert.equal(result.blocks[0].fused_label, "10 vueltas");
  assert.equal(shouldShowKmSplits(result), true);
  assert.equal(isUnguidedComparison(result), false);
});

test("unguided auto-lap: mensaje + km_splits, sin tabla de bloques", () => {
  const laps = Array.from({ length: 9 }, (_, i) => lap({ t: 350 + i, d: 1000 + i }));
  const result = compareBlocks({
    structure: test3kStructure(),
    laps,
    vdot: VDOT_PUSH,
  });
  assert.equal(isUnguidedComparison(result), true);
  assert.equal(result.message, UNGUIDED_MESSAGE);
  assert.equal(result.blocks.length, 0);
  assert.equal(shouldShowKmSplits(result), true);
  assert.equal(result.km_splits.length, 9);
});

test("incompleto y extra no se etiquetan como fallo", () => {
  assert.equal(blockStatusNote({ no_data: true }), "Sin datos del reloj");
  assert.equal(blockStatusNote({ incomplete: true, no_data: false }), "Registro parcial");
  assert.equal(extraLabel({ reason: "glitch", name: "Vuelta 1" }), "Vuelta muy corta");
  assert.equal(extraLabel({ reason: "unmatched", name: "Vuelta 3" }), "Vuelta 3");
});

test("badge por zona real: Intervalo + E pace es RODAJE, M pace es RITMO", () => {
  assert.equal(kindBadge({
    kind: "work",
    step_name: "Intervalo",
    description: "50' E pace",
    target_effort: "6:38-6:03",
    target_zone: "E",
  }).text, "RODAJE");
  assert.equal(kindBadge({
    kind: "work",
    step_name: "Intervalo",
    description: "10' M pace",
    target_effort: "5:18-5:12",
    target_zone: "M",
  }).text, "RITMO");
  assert.equal(kindBadge({
    kind: "work",
    step_name: "Intervalo",
    description: "10' T pace",
    target_zone: "T",
  }).text, "RITMO");
  assert.equal(kindBadge({
    kind: "work",
    step_name: "Intervalo",
    description: "activación R pace",
    target_zone: "R",
  }).text, "RÁPIDO");
});

test("bloque no emparejado con posteriores sí emparejados: No realizado", () => {
  const blocks = [{ no_data: true }, { no_data: false }];
  assert.equal(blockStatusNote(blocks[0], { blocks, index: 0 }), "No realizado");
  assert.equal(blockStatusNote(blocks[1], { blocks, index: 1 }), null);
  assert.equal(
    blockStatusNote({ no_data: true }, { blocks: [{ no_data: true }, { no_data: true }], index: 0 }),
    "Sin datos del reloj",
  );
});

test("seriesCompliance: cuenta en ritmo / rápidas / lentas y la variación", async () => {
  const { seriesCompliance } = await import("./registroComparisonView.js");
  const rep = (actual) => ({ kind: "work", has_objective: true, planned_pace_s: 255, actual_pace_s: actual });
  const r = seriesCompliance([
    { kind: "warmup", planned_pace_s: 350, actual_pace_s: 345 },
    rep(252), rep(256), rep(258), rep(249), rep(263),
    { kind: "recovery", planned_pace_s: 400, actual_pace_s: 430 },
  ]);
  assert.equal(r.total, 5);
  assert.equal(r.inRange, 3);
  assert.equal(r.faster, 1); // 249: 6 s más rápida
  assert.equal(r.slower, 1); // 263: 8 s más lenta
  assert.equal(r.spread, 14);
  assert.equal(r.verdict, "Algo irregular");
  assert.equal(seriesCompliance([rep(255)]), null);
});

test("recuperación trotada: muestra ritmo y Δ en gris; quieto: sin ritmo", async () => {
  const { actualText, deltaDisplay, showsDelta } = await import("./registroComparisonView.js");
  const trot = { kind: "recovery", actual_pace_s: 362, actual_dur_s: 145, actual_dist_m: 401, planned_pace_s: 408, delta_s: -46 };
  assert.equal(actualText(trot), "6:02/km · 2:25 · 401 m");
  assert.deepEqual(deltaDisplay(trot), { text: "-46s", faster: null });
  const quieto = { kind: "rest", actual_pace_s: 1500, actual_dur_s: 90, actual_dist_m: 60, delta_s: 900 };
  assert.equal(showsDelta(quieto), false);
  assert.doesNotMatch(actualText(quieto), /\/km/);
});
