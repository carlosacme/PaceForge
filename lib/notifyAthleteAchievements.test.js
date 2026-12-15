import { test } from "node:test";
import assert from "node:assert/strict";
import { achievementsPushCopy } from "./notifyAthleteAchievements.js";

test("texto del aviso de logros", () => {
  assert.deepEqual(achievementsPushCopy([{ code: "KM_100" }]), { title: "🏅 ¡Nuevo logro!", body: "Desbloqueaste 🏅 Centurión" });
  assert.equal(achievementsPushCopy([{ code: "KM_50" }, { code: "SPEED_DEMON" }]).title, "🏅 ¡2 logros nuevos!");
  assert.equal(achievementsPushCopy([]), null);
});
