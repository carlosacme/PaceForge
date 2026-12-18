/**
 * Pide el bienestar de intervals.icu y calcula la disposición del día.
 * Caché por atleta y día en sessionStorage (no repite llamadas al navegar).
 */
import { supabase } from "./supabase";
import { readinessFromWellness } from "./readiness";

const KEY = "raf_readiness_v1";
const memo = new Map();

function readCache() {
  try {
    return JSON.parse(sessionStorage.getItem(KEY) || "{}") || {};
  } catch {
    return {};
  }
}

export async function fetchReadiness(athleteId) {
  const today = new Date().toLocaleDateString("en-CA");
  const k = `${athleteId}:${today}`;
  const cache = readCache();
  if (k in cache) return cache[k];
  if (memo.has(k)) return memo.get(k);
  const p = (async () => {
    try {
      const { data: { session } } = await supabase.auth.getSession();
      if (!session?.access_token) return null;
      const resp = await fetch("/api/integrations", {
        method: "POST",
        headers: { "Content-Type": "application/json", Authorization: `Bearer ${session.access_token}` },
        body: JSON.stringify({ action: "wellness", athlete_id: athleteId }),
      });
      if (!resp.ok) return null;
      const data = await resp.json();
      if (!data?.connected) return null;
      const r = readinessFromWellness(data.rows || [], data.today || today);
      const all = readCache();
      all[k] = r;
      try { sessionStorage.setItem(KEY, JSON.stringify(all)); } catch { /* lleno */ }
      return r;
    } catch {
      return null;
    }
  })();
  memo.set(k, p);
  return p;
}
