import { useEffect, useState } from "react";
import { supabase } from "../lib/supabase";

/** Carreras sin entreno programado de un atleta (últimos `days` días). Tabla opcional: si falla, lista vacía. */
export default function useUnplannedRuns(athleteId, days = 120) {
  const [st, setSt] = useState({ id: null, rows: [] });
  useEffect(() => {
    let alive = true;
    if (!athleteId) return undefined;
    const since = new Date(Date.now() - days * 86400000).toISOString().slice(0, 10);
    supabase.from("unplanned_activities")
      .select("id, athlete_id, activity_id, activity_date, name, sport, distance_km, duration_min, avg_pace_s, avg_hr, max_hr, elevation_m, started_at")
      .eq("athlete_id", athleteId).gte("activity_date", since)
      .order("activity_date", { ascending: false }).limit(100)
      .then(({ data, error }) => { if (alive) setSt({ id: athleteId, rows: error ? [] : (data || []) }); }, () => {});
    return () => { alive = false; };
  }, [athleteId, days]);
  return st.id === athleteId ? st.rows : [];
}
