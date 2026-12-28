import { CapacitorHttp } from "@capacitor/core";
import { SITE_ORIGIN, isBundledIosApp } from "./platform";

/**
 * /api en la app de iPhone con la interfaz empaquetada.
 *
 * Ahí el documento vive en capacitor://localhost, así que fetch("/api/...")
 * buscaría el archivo dentro del teléfono. Estas llamadas se mandan al sitio
 * por la red nativa (CapacitorHttp), que no pasa por CORS: el backend no cambia.
 * Todo lo demás (Supabase, mapas, build-id.txt) sigue por el fetch normal.
 * En web y Android no se instala nada.
 */

/** URL absoluta si es una llamada a nuestra API; null si no lo es. */
export function toRemoteApiUrl(input) {
  return typeof input === "string" && input.startsWith("/api/") ? `${SITE_ORIGIN}${input}` : null;
}

const abortError = () => new DOMException("The operation was aborted.", "AbortError");

/** Hace la petición nativa y la devuelve como una Response estándar. */
export async function nativeApiFetch(url, init = {}, http = CapacitorHttp) {
  const { signal } = init;
  if (signal?.aborted) throw abortError();

  const options = {
    url,
    method: String(init.method || "GET").toUpperCase(),
    headers: Object.fromEntries(new Headers(init.headers || {}).entries()),
    responseType: "text",
  };
  if (init.body != null) {
    if (typeof init.body !== "string") throw new TypeError("La API solo admite cuerpos de texto en iOS");
    options.data = init.body;
    // Sin Content-Type el plugin nativo descarta el cuerpo en silencio.
    if (!options.headers["content-type"]) options.headers["content-type"] = "text/plain;charset=UTF-8";
  }

  let onAbort;
  const aborted = new Promise((_, reject) => {
    onAbort = () => reject(abortError());
    signal?.addEventListener("abort", onAbort, { once: true });
  });

  let result;
  try {
    result = await Promise.race([http.request(options), aborted]);
  } catch (e) {
    if (e?.name === "AbortError") throw e;
    // fetch señala los fallos de red con TypeError; los mensajes de error dependen de eso.
    throw new TypeError("Failed to fetch", { cause: e });
  } finally {
    signal?.removeEventListener("abort", onAbort);
  }

  const headers = new Headers();
  for (const [name, value] of Object.entries(result.headers || {})) {
    // El cuerpo ya llega descomprimido.
    if (/^(content-encoding|content-length|set-cookie)$/i.test(name)) continue;
    try {
      headers.set(name, String(value));
    } catch {
      /* cabecera no representable */
    }
  }
  const { status, data } = result;
  // El plugin entrega el JSON ya convertido en objeto.
  const isText = typeof data === "string" || data == null;
  const body = isText ? (data ?? "") : JSON.stringify(data);
  const noBody = status === 204 || status === 205 || status === 304;
  return new Response(noBody ? null : body, { status, headers });
}

/** Desvía fetch("/api/...") al sitio. Solo en iOS empaquetado. Idempotente. */
export function installBundledIosApi(target = globalThis, http = CapacitorHttp) {
  if (!isBundledIosApp(target.location) || target.__rafBundledApi) return false;
  const webFetch = target.fetch.bind(target);
  target.fetch = (input, init) => {
    const url = toRemoteApiUrl(input);
    return url ? nativeApiFetch(url, init, http) : webFetch(input, init);
  };
  target.__rafBundledApi = true;
  return true;
}
