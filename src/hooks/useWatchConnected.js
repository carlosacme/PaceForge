import { useEffect, useState } from "react";
import { fetchActiveDeviceConnections } from "../components/shared/appShared";

/**
 * ¿El atleta tiene intervals.icu conectado (la vía por la que los entrenos
 * llegan al reloj)? null mientras carga o si la consulta falló: en ese caso
 * la UI no muestra estado de reloj en vez de afirmar algo en falso.
 */
export function useWatchConnected(athleteId) {
  const [connected, setConnected] = useState(null);
  useEffect(() => {
    let cancelled = false;
    if (!athleteId) return undefined;
    fetchActiveDeviceConnections([athleteId]).then(({ ok, byAthlete }) => {
      if (cancelled) return;
      if (!ok) { setConnected(null); return; }
      setConnected((byAthlete[String(athleteId)] || []).some((c) => c.provider === "intervals_icu"));
    });
    return () => { cancelled = true; };
  }, [athleteId]);
  return athleteId ? connected : null;
}
