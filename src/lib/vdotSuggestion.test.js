import test from "node:test";
import assert from "node:assert/strict";
import { pacesForVdot } from "./vdot.js";
import { impliedVdotForPace, sessionImpliedVdot, vdotSuggestion, vdotSuggestionCopy } from "./vdotSuggestion.js";

test("ritmo de zona de un VDOT devuelve ese VDOT", () => {
  for (const z of ["T", "I", "R", "M"]) {
    assert.equal(Math.round(impliedVdotForPace(z, pacesForVdot(47)[z])), 47);
  }
  assert.equal(impliedVdotForPace("E", 330), null);
  assert.equal(impliedVdotForPace("I", 30), null);
});

test("sesión: promedio pesado de bloques de trabajo válidos", () => {
  const I49 = pacesForVdot(49).I;
  const cmp = {
    mode: "matched",
    blocks: [
      { kind: "warmup", has_objective: true, target_zone: "E", actual_pace_s: 360, actual_dur_s: 900, actual_dist_m: 2500 },
      { kind: "work", has_objective: true, target_zone: "I", actual_pace_s: I49, actual_dur_s: 230, actual_dist_m: 1000 },
      { kind: "work", has_objective: true, target_zone: "I", actual_pace_s: I49, actual_dur_s: 230, actual_dist_m: 1000 },
      { kind: "work", has_objective: true, target_zone: "I", actual_pace_s: 200, actual_dur_s: 50, actual_dist_m: 150 },
      { kind: "work", has_objective: true, target_zone: "I", incomplete: true, actual_pace_s: 300, actual_dur_s: 100, actual_dist_m: 400 },
    ],
  };
  const r = sessionImpliedVdot(cmp);
  assert.equal(Math.round(r.vdot), 49);
  assert.equal(r.blocks, 2);
  assert.equal(sessionImpliedVdot({ mode: "unguided", blocks: [] }), null);
});

test("sugiere subir con 3+ sesiones consistentes; tope de 3 puntos", () => {
  const s = vdotSuggestion({ currentVdot: 47, samples: [{ vdot: 49.2 }, { vdot: 48.8 }, { vdot: 49.6 }, { vdot: 47.1 }] });
  assert.equal(s.direction, "up");
  assert.equal(s.suggested, 49);
  assert.equal(s.consistent, 3);
  assert.match(vdotSuggestionCopy(s).title, /47 → 49/);
  const big = vdotSuggestion({ currentVdot: 40, samples: [{ vdot: 46 }, { vdot: 45 }, { vdot: 47 }] });
  assert.equal(big.suggested, 43);
});

test("no sugiere con pocas sesiones, diferencia chica o resultados mezclados", () => {
  assert.equal(vdotSuggestion({ currentVdot: 47, samples: [{ vdot: 50 }, { vdot: 50 }] }), null);
  assert.equal(vdotSuggestion({ currentVdot: 47, samples: [{ vdot: 47.5 }, { vdot: 47.6 }, { vdot: 47.4 }] }), null);
  assert.equal(vdotSuggestion({ currentVdot: 47, samples: [{ vdot: 50 }, { vdot: 49 }, { vdot: 45 }, { vdot: 44 }] }), null);
});

test("bajar: copy pide revisar cansancio o calor", () => {
  const s = vdotSuggestion({ currentVdot: 50, samples: [{ vdot: 47.5 }, { vdot: 48 }, { vdot: 47.8 }] });
  assert.equal(s.direction, "down");
  assert.equal(s.suggested, 48);
  assert.match(vdotSuggestionCopy(s).body, /calor/);
});

test("caso real Julio 15-dic (6x1000 a VDOT 38,9): sus series (4:15/km) equivalen a ~VDOT 46", async () => {
  const { compareBlocks } = await import("./blockComparison.js");
  const E = "6:58-6:21";
  const structure = [
    { block_type: "Calentamiento", target_pace: E, target_zone: "E", duration_min: "15" },
    ...Array.from({ length: 6 }, () => [
      { block_type: "Intervalo", description: "1km", distance_km: "1", target_pace: "4:55-4:49", target_zone: "I" },
      { block_type: "Recuperación", description: "Rec", distance_km: "0.4", target_pace: "6:30-7:05/km" },
    ]).flat(),
    { block_type: "Enfriamiento", target_pace: E, target_zone: "E", duration_min: "10" },
  ];
  const real = [[901, 2480], [258, 1000], [145, 400], [258, 1000], [157, 402], [256, 1000], [154, 404],
    [254, 1000], [155, 400], [255, 1000], [159, 397], [255, 1000], [165, 401], [600, 1690]];
  const laps = real.map(([t, d]) => ({ moving_time: t, distance: d, type: "WORK" }));
  const r = sessionImpliedVdot(compareBlocks({ structure, laps, vdot: 38.9, currentVdot: 38.9 }));
  assert.equal(r.blocks, 6);
  assert.ok(r.vdot > 45 && r.vdot < 47, String(r.vdot));
});
