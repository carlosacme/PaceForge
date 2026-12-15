import { test } from "node:test";
import assert from "node:assert/strict";
import { canReloadNow, cacheBustedUrl, reloadForNewBuild } from "./staleBuild.js";

const mem = () => { const m = {}; return { getItem: (k) => m[k] ?? null, setItem: (k, v) => { m[k] = v; } }; };

test("recarga una sola vez cada 30 s", () => {
  const s = mem();
  const loc = { href: "https://x.com/app?a=1#h", replace(u) { this.to = u; } };
  assert.equal(reloadForNewBuild({ now: 1000, storage: s, loc }), true);
  assert.equal(loc.to, "https://x.com/app?a=1&_v=1000#h");
  assert.equal(reloadForNewBuild({ now: 20000, storage: s, loc }), false);
  assert.equal(canReloadNow(40000, s), true);
});

test("cacheBustedUrl conserva ruta, consulta y ancla", () => {
  assert.equal(cacheBustedUrl("https://x.com/", 5), "https://x.com/?_v=5");
});
