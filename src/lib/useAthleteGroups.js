import { useCallback, useEffect, useState } from "react";
import { supabase } from "./supabase";

/** Grupos de atletas del coach (tabla athlete_groups). */
export function useAthleteGroups(enabled = true) {
  const [groups, setGroups] = useState([]);
  const reload = useCallback(async () => {
    const { data, error } = await supabase.from("athlete_groups").select("id,name,athlete_ids").order("name");
    if (!error) setGroups(data || []);
  }, []);
  useEffect(() => {
    if (!enabled) return undefined;
    let cancelled = false;
    supabase.from("athlete_groups").select("id,name,athlete_ids").order("name")
      .then(({ data, error }) => { if (!cancelled && !error) setGroups(data || []); }, () => {});
    return () => { cancelled = true; };
  }, [enabled]);
  const create = useCallback(async (name, ids) => {
    const { error } = await supabase.from("athlete_groups").insert({ name: name.trim().slice(0, 60), athlete_ids: ids.map(Number) });
    if (!error) await reload();
    return !error;
  }, [reload]);
  const remove = useCallback(async (id) => {
    const { error } = await supabase.from("athlete_groups").delete().eq("id", id);
    if (!error) setGroups((g) => g.filter((x) => x.id !== id));
    return !error;
  }, []);
  return { groups, create, remove, reload };
}
