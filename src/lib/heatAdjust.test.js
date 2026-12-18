import test from "node:test";
import assert from "node:assert/strict";
import { dewPointC, heatAdjustment, adjustPaceText, bestRunSlot, qualityTargets } from "./heatAdjust.js";

test("punto de rocío", () => {
  assert.equal(Math.round(dewPointC(30, 80)), 26);
  assert.equal(Math.round(dewPointC(20, 50)), 9);
});

test("ajuste por calor: fresco 0 %, Buenaventura típico ~5 %, extremo no se recomienda fuerte", () => {
  assert.equal(heatAdjustment(15, 50).pct, 0);
  const pac = heatAdjustment(28, 85); // 82 °F + ~77 °F rocío ≈ 159
  assert.ok(pac.pct > 4 && pac.pct < 6.5, JSON.stringify(pac));
  assert.equal(pac.level, "high");
  const x = heatAdjustment(35, 85);
  assert.equal(x.hardNotAdvised, true);
  assert.equal(x.pct, 10);
});

test("ajusta textos de ritmo", () => {
  assert.equal(adjustPaceText("4:18-4:12", 3), "4:26-4:20");
  assert.equal(adjustPaceText("6:30-7:05/km", 0), "6:30-7:05/km");
});

test("mejor franja: la más fresca entre 5 a. m. y 8 p. m.", () => {
  const now = new Date(2026, 11, 18, 18, 0);
  const at = (d, h) => new Date(2026, 11, d, h, 0).toISOString();
  const slots = [
    { time: at(18, 21), temp: 26, humidity: 85 },
    { time: at(19, 0), temp: 25, humidity: 90 },
    { time: at(19, 3), temp: 24, humidity: 92 },
    { time: at(19, 6), temp: 24.5, humidity: 90 },
    { time: at(19, 12), temp: 31, humidity: 70 },
    { time: at(19, 18), temp: 28, humidity: 80 },
  ];
  const b = bestRunSlot(slots, { now });
  assert.equal(new Date(b.time).getHours(), 6);
});

test("ritmos de calidad del entreno", () => {
  const st = [
    { block_type: "Calentamiento", target_pace: "6:06-5:33" },
    { block_type: "Intervalo", target_zone: "I", target_pace: "4:18-4:12" },
    { block_type: "Recuperación", target_pace: "6:30-7:05/km" },
    { block_type: "Intervalo", target_zone: "I", target_pace: "4:18-4:12" },
    { block_type: "Intervalo", target_zone: "T", target_pace: "4:34-4:28" },
  ];
  assert.deepEqual(qualityTargets(st), [{ label: "I", pace: "4:18-4:12" }, { label: "T", pace: "4:34-4:28" }]);
});
