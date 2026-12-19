import test from "node:test";
import assert from "node:assert/strict";
import { billingStatus, athleteReminder, shouldPushToday, prevPeriod, fmtMoney } from "./billing.js";

const b = { amount: 120000, currency: "COP", due_day: 5, remind_days: 3, active: true, since_period: "2026-11" };

test("estados a lo largo del mes", () => {
  assert.equal(billingStatus(b, [{ period: "2026-11" }], "2026-12-01").state, "upcoming");
  const soon = billingStatus(b, [{ period: "2026-11" }], "2026-12-02");
  assert.equal(soon.state, "due_soon"); assert.equal(soon.daysLeft, 3);
  assert.equal(billingStatus(b, [{ period: "2026-11" }], "2026-12-05").daysLeft, 0);
  const late = billingStatus(b, [{ period: "2026-11" }], "2026-12-08");
  assert.equal(late.state, "overdue"); assert.equal(late.daysLate, 3); assert.equal(late.label, "diciembre");
  assert.equal(billingStatus(b, [{ period: "2026-11" }, { period: "2026-12" }], "2026-12-08").state, "paid");
});

test("deuda del mes anterior manda y no se cobra antes de empezar", () => {
  const s = billingStatus(b, [], "2026-12-20");
  assert.equal(s.state, "overdue"); assert.equal(s.period, "2026-11");
  const fresh = { ...b, since_period: "2026-12" };
  assert.equal(billingStatus(fresh, [], "2026-12-01").state, "upcoming");
  assert.equal(billingStatus({ ...b, active: false }, [], "2026-12-20"), null);
});

test("recordatorios: primer día de aviso, el día del vencimiento y a los 3 y 7 días", () => {
  const pays = [{ period: "2026-11" }];
  const days = ["2026-12-01", "2026-12-02", "2026-12-03", "2026-12-05", "2026-12-06", "2026-12-08", "2026-12-12", "2026-12-13"];
  const pushed = days.filter((d) => shouldPushToday(billingStatus(b, pays, d), b));
  assert.deepEqual(pushed, ["2026-12-02", "2026-12-05", "2026-12-08", "2026-12-12"]);
  assert.match(athleteReminder(billingStatus(b, pays, "2026-12-02"), b).body, /diciembre .*vence en 3 días/);
  assert.equal(prevPeriod("2027-01"), "2026-12");
  assert.match(fmtMoney(120000), /120\.000/);
});

test("bandeja del coach: alerta solo si está vencida", async () => {
  const { buildCoachAlerts } = await import("../../lib/coachAlerts.js");
  const base = { athletes: [{ id: 1, name: "Julio" }, { id: 2, name: "Ana" }], todayYmd: "2026-12-10", upcomingLoaded: false };
  const billing = [{ athlete_id: 1, ...b }, { athlete_id: 2, ...b }];
  const payments = [{ athlete_id: 1, period: "2026-11" }, { athlete_id: 2, period: "2026-11" }, { athlete_id: 2, period: "2026-12" }];
  const pays = buildCoachAlerts({ ...base, billing, payments }).filter((a) => a.kind === "pay");
  assert.equal(pays.length, 1);
  assert.equal(pays[0].athleteId, "1");
  assert.match(pays[0].title, /diciembre/);
  assert.match(pays[0].detail, /hace 5 días/);
});
