import { test } from "node:test";
import assert from "node:assert/strict";
import { getThemePref, resolveTheme } from "./theme.js";

test("preferencia por defecto: automático", () => {
  assert.equal(getThemePref({ getItem: () => null }), "auto");
  assert.equal(getThemePref({ getItem: () => "rosa" }), "auto");
  assert.equal(getThemePref({ getItem: () => "dark" }), "dark");
  assert.equal(getThemePref({ getItem: () => { throw new Error("x"); } }), "auto");
});

test("resolveTheme sigue al sistema solo en automático", () => {
  assert.equal(resolveTheme("auto", true), "dark");
  assert.equal(resolveTheme("auto", false), "light");
  assert.equal(resolveTheme("light", true), "light");
  assert.equal(resolveTheme("dark", false), "dark");
});
