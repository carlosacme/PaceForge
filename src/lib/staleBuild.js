/**
 * Recuperación tras un deploy: si el teléfono tiene la página vieja en caché y
 * pide un archivo (chunk) que ya no existe, la app quedaría en blanco o en
 * "cargando" para siempre. Se recarga UNA vez saltando la caché.
 * (El mismo criterio está duplicado en línea en index.html para cuando falla
 * el script principal y la app ni siquiera arranca.)
 */
export const STALE_RELOAD_KEY = "raf_stale_reload_at";
export const STALE_RELOAD_COOLDOWN_MS = 30000;

export function canReloadNow(now = Date.now(), storage = globalThis.sessionStorage) {
  try {
    const last = Number(storage?.getItem(STALE_RELOAD_KEY) || 0);
    return !last || now - last > STALE_RELOAD_COOLDOWN_MS;
  } catch {
    return false;
  }
}

/** URL con un parámetro que obliga a pedir el HTML nuevo. */
export function cacheBustedUrl(href, now = Date.now()) {
  const u = new URL(href);
  u.searchParams.set("_v", String(now));
  return u.toString();
}

export function reloadForNewBuild({ now = Date.now(), storage = globalThis.sessionStorage, loc = globalThis.location } = {}) {
  if (!canReloadNow(now, storage)) return false;
  try {
    storage?.setItem(STALE_RELOAD_KEY, String(now));
  } catch {
    return false;
  }
  loc.replace(cacheBustedUrl(loc.href, now));
  return true;
}

/** Quita el parámetro _v de la barra de direcciones tras la recarga. */
export function cleanCacheBuster(loc = globalThis.location, hist = globalThis.history) {
  try {
    const u = new URL(loc.href);
    if (!u.searchParams.has("_v")) return;
    u.searchParams.delete("_v");
    hist.replaceState(hist.state, "", u.pathname + (u.search || "") + u.hash);
  } catch {
    /* ignore */
  }
}
