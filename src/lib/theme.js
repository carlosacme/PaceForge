/**
 * Tema claro/oscuro. Preferencia por dispositivo: "auto" (según el celular),
 * "light" o "dark". Se aplica como clase en <html> antes de pintar.
 */
export const THEME_KEY = "raf_theme";
export const THEME_OPTIONS = [
  { id: "auto", label: "Automático" },
  { id: "light", label: "Claro" },
  { id: "dark", label: "Oscuro" },
];

export function getThemePref(storage = globalThis.localStorage) {
  try {
    const v = storage?.getItem(THEME_KEY);
    return v === "light" || v === "dark" || v === "auto" ? v : "auto";
  } catch {
    return "auto";
  }
}

export function resolveTheme(pref, systemDark) {
  if (pref === "dark") return "dark";
  if (pref === "light") return "light";
  return systemDark ? "dark" : "light";
}

let mql = null;

function systemDark() {
  try {
    return Boolean(globalThis.matchMedia?.("(prefers-color-scheme: dark)").matches);
  } catch {
    return false;
  }
}

export function applyTheme(pref = getThemePref(), doc = globalThis.document) {
  if (!doc?.documentElement) return "light";
  const theme = resolveTheme(pref, systemDark());
  doc.documentElement.classList.toggle("pf-dark", theme === "dark");
  // La hoja oscura (muchos selectores sobre estilos en línea) solo se activa
  // en modo oscuro: en claro no debe costar nada al recalcular estilos.
  try {
    globalThis.__rafSetDarkStylesheet?.(theme === "dark");
  } catch {
    /* ignore */
  }
  const meta = doc.querySelector?.('meta[name="theme-color"]');
  if (meta) meta.setAttribute("content", theme === "dark" ? "#0b1220" : "#ff8a3d");
  return theme;
}

/** Guarda la preferencia y la aplica; avisa a la app para refrescar controles. */
export function setThemePref(pref) {
  try {
    globalThis.localStorage?.setItem(THEME_KEY, pref);
  } catch {
    /* sin almacenamiento: solo esta sesión */
  }
  applyTheme(pref);
  try {
    globalThis.dispatchEvent?.(new CustomEvent("raf:theme", { detail: pref }));
  } catch {
    /* ignore */
  }
}

/** Sigue el cambio claro/oscuro del sistema cuando la preferencia es "auto". */
export function watchSystemTheme() {
  try {
    if (mql || !globalThis.matchMedia) return;
    mql = globalThis.matchMedia("(prefers-color-scheme: dark)");
    mql.addEventListener?.("change", () => applyTheme());
  } catch {
    /* ignore */
  }
}
