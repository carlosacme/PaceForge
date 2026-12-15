import { test } from "node:test";
import assert from "node:assert/strict";
import { weekCompletion, claimWeekCelebration, mondayYmd } from "./celebrate.js";

const mem = () => { const m = {}; return { getItem: (k) => m[k] ?? null, setItem: (k, v) => { m[k] = v; } }; };

test("mondayYmd", () => {
  assert.equal(mondayYmd("2026-12-20"), "2026-12-14");
  assert.equal(mondayYmd("2026-12-14"), "2026-12-14");
});

test("semana completa solo con todas hechas y al menos 2", () => {
  const ws = [
    { scheduled_date: "2026-12-14", done: true },
    { scheduled_date: "2026-12-16", done: true },
    { scheduled_date: "2026-12-21", done: false },
  ];
  assert.deepEqual(weekCompletion(ws, "2026-12-16"), { monday: "2026-12-14", done: 2, total: 2, complete: true });
  assert.equal(weekCompletion([...ws, { scheduled_date: "2026-12-19", done: false }], "2026-12-16").complete, false);
  assert.equal(weekCompletion([{ scheduled_date: "2026-12-14", done: true }], "2026-12-14").complete, false);
});

test("una celebración por semana", () => {
  const s = mem();
  assert.equal(claimWeekCelebration(85, "2026-12-14", s), true);
  assert.equal(claimWeekCelebration(85, "2026-12-14", s), false);
  assert.equal(claimWeekCelebration(85, "2026-12-21", s), true);
});
