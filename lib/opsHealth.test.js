import test from "node:test";
import assert from "node:assert/strict";
import { cronHealthProblems, healthEmail, stripSecrets } from "./opsHealth.js";

const now = Date.parse("2026-12-16T15:00:00Z");
const h = (hours) => new Date(now - hours * 3600000).toISOString();

test("todo al día: sin problemas", () => {
  const runs = [
    { job: "remind", started_at: h(3), ok: true },
    { job: "watch-sync", started_at: h(2), ok: true },
    { job: "tomorrow-preview", started_at: h(14), ok: true },
    { job: "weekly-summary", started_at: h(60), ok: true },
    { job: "backup", started_at: h(70), ok: true },
  ];
  assert.deepEqual(cronHealthProblems(runs, { nowMs: now, trackingSinceMs: Date.parse("2026-12-01") }), []);
});

test("falló, no corrió y nunca corrió", () => {
  const runs = [
    { job: "remind", started_at: h(30), ok: true },
    { job: "remind", started_at: h(50), ok: true },
    { job: "watch-sync", started_at: h(2), ok: false, status: 500, error: "Error interno" },
    { job: "tomorrow-preview", started_at: h(14), ok: true },
    { job: "weekly-summary", started_at: h(60), ok: true },
  ];
  const p = cronHealthProblems(runs, { nowMs: now, trackingSinceMs: Date.parse("2026-12-01") });
  assert.deepEqual(p.map((x) => `${x.job}:${x.kind}`), ["remind:missing", "watch-sync:failed", "backup:missing"]);
  assert.match(p[1].detail, /HTTP 500/);
  const mail = healthEmail(p);
  assert.match(mail.subject, /3 procesos/);
  assert.match(mail.html, /Sincronización del reloj/);
});

test("recién instalado: lo que aún no tocaba correr no alarma", () => {
  const runs = [{ job: "remind", started_at: h(3), ok: true }];
  const p = cronHealthProblems(runs, { nowMs: now, trackingSinceMs: now - 3 * 3600000 });
  assert.deepEqual(p, []);
});

test("la copia no lleva secretos", () => {
  assert.deepEqual(stripSecrets([{ id: 1, access_token: "x", refresh_token: "y", api_key: "z", provider: "icu" }]), [{ id: 1, provider: "icu" }]);
});
