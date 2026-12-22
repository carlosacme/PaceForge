import { useCallback, useEffect, useMemo, useState } from "react";
import { supabase } from "../../lib/supabase";
import { readStructure } from "../../lib/workoutStructure";
import { compareBlocks } from "../../lib/blockComparison";
import { mapLimit } from "../../lib/mapLimit";
import { sessionImpliedVdot, vdotSuggestion } from "../../lib/vdotSuggestion";
import { pacesLegacyShape, predictRaceSeconds } from "../../lib/vdot";
import {
  EVAL_DISTANCES,
  formatLocalYMD,
  resyncPacesAfterEvaluation,
  sendPaceUpdatePushToAthlete,
} from "../shared/appShared";

const QUALITY = new Set(["tempo", "interval", "long"]);
const WINDOW_DAYS = 42;
const MAX_SESSIONS = 6;
const DISMISS_KEY = "raf_vdot_suggestion_dismissed";

async function fetchLaps(w, token) {
  const resp = await fetch("/api/integrations", {
    method: "POST",
    headers: { "Content-Type": "application/json", Authorization: `Bearer ${token}` },
    body: JSON.stringify({ action: "activity-intervals", athlete_id: w.athlete_id, activity_id: w.intervals_activity_id }),
  });
  if (!resp.ok) return null;
  const data = await resp.json().catch(() => null);
  return Array.isArray(data?.icu_intervals) ? data.icu_intervals : null;
}

function readDismissed() {
  try {
    return JSON.parse(localStorage.getItem(DISMISS_KEY) || "{}") || {};
  } catch {
    return {};
  }
}

/**
 * Sugerencia de VDOT para la ficha del coach: baja las vueltas de las últimas
 * sesiones de calidad (máx. 6, 6 semanas) y compara con su zona.
 */
export function useVdotSuggestion({ athlete, workouts, athleteVdot, enabled = true, coachUserId, onApplied, notify }) {
  const [samples, setSamples] = useState(null);
  const [applying, setApplying] = useState(false);
  const [dismissedTick, setDismissedTick] = useState(0);

  const candidates = useMemo(() => {
    const today = formatLocalYMD(new Date());
    const from = formatLocalYMD(new Date(Date.now() - WINDOW_DAYS * 86400000));
    return (workouts || [])
      .filter((w) => QUALITY.has(w.type) && w.intervals_activity_id
        && w.scheduled_date >= from && w.scheduled_date <= today
        && readStructure(w)?.length)
      .sort((a, b) => b.scheduled_date.localeCompare(a.scheduled_date))
      .slice(0, MAX_SESSIONS);
  }, [workouts]);
  const candidateKey = candidates.map((w) => `${w.id}:${w.intervals_activity_id}`).join(",");

  useEffect(() => {
    setSamples(null);
    if (!athlete?.id || !athleteVdot || candidates.length < 3) return undefined;
    let cancelled = false;
    const cacheKey = `raf_vdot_samples:${athlete.id}:${candidateKey}`;
    try {
      const cached = sessionStorage.getItem(cacheKey);
      if (cached) {
        setSamples(JSON.parse(cached));
        return undefined;
      }
    } catch { /* sin caché */ }
    if (!enabled) return undefined;
    (async () => {
      const { data: { session } } = await supabase.auth.getSession();
      if (!session?.access_token || cancelled) return;
      const out = await mapLimit(candidates, 2, async (w) => {
        try {
          const laps = await fetchLaps(w, session.access_token);
          if (!laps?.length) return null;
          const generated = Number(w.generated_with_vdot);
          const cmp = compareBlocks({
            structure: readStructure(w),
            laps,
            vdot: Number.isFinite(generated) && generated > 0 ? generated : athleteVdot,
            currentVdot: athleteVdot,
          });
          const r = sessionImpliedVdot(cmp);
          return r ? { date: w.scheduled_date, title: w.title, vdot: r.vdot } : null;
        } catch {
          return null;
        }
      }, { shouldStop: () => cancelled });
      if (cancelled) return;
      const list = out.filter(Boolean);
      setSamples(list);
      try { sessionStorage.setItem(cacheKey, JSON.stringify(list)); } catch { /* lleno */ }
    })();
    return () => { cancelled = true; };
    // candidateKey resume candidates.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [athlete?.id, athleteVdot, candidateKey, enabled]);

  const suggestion = useMemo(() => {
    if (!samples) return null;
    const s = vdotSuggestion({ samples, currentVdot: athleteVdot });
    if (!s) return null;
    const dismissed = readDismissed()[String(athlete?.id)];
    if (dismissed === `${s.current}->${s.suggested}`) return null;
    return s;
    // dismissedTick fuerza a releer lo descartado.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [samples, athleteVdot, athlete?.id, dismissedTick]);

  const dismiss = useCallback(() => {
    if (!suggestion || !athlete?.id) return;
    const all = readDismissed();
    all[String(athlete.id)] = `${suggestion.current}->${suggestion.suggested}`;
    try { localStorage.setItem(DISMISS_KEY, JSON.stringify(all)); } catch { /* sin storage */ }
    setDismissedTick((t) => t + 1);
  }, [suggestion, athlete?.id]);

  /** Guarda una evaluación "por entrenos" y recalcula los ritmos futuros. */
  const apply = useCallback(async () => {
    if (!suggestion || !athlete?.id || applying) return;
    setApplying(true);
    const vdot = suggestion.suggested;
    const { data: last } = await supabase
      .from("athlete_evaluations")
      .select("hr_zones, fc_max, fc_reposo")
      .eq("athlete_id", athlete.id)
      .order("created_at", { ascending: false })
      .limit(1);
    const prev = last?.[0] || {};
    const payload = {
      athlete_id: athlete.id,
      coach_id: coachUserId,
      method: "entrenos",
      test_type: "entrenos",
      test_date: formatLocalYMD(new Date()),
      input_data: {
        method: "entrenos",
        previous_vdot: suggestion.current,
        median_vdot: suggestion.median,
        sessions: suggestion.samples.map((s) => ({ date: s.date, title: s.title, vdot: s.vdot })),
      },
      vdot,
      paces: pacesLegacyShape(vdot),
      hr_zones: prev.hr_zones ?? null,
      predicted_times: EVAL_DISTANCES.map((d) => ({ id: d.id, seconds: predictRaceSeconds(vdot, d.meters) })),
      fc_max: prev.fc_max ?? null,
      fc_reposo: prev.fc_reposo ?? null,
      notes: `Ajuste por entrenos: ${suggestion.consistent} de ${suggestion.sessions} sesiones de calidad.`,
    };
    const { error } = await supabase.from("athlete_evaluations").insert(payload);
    if (error) {
      setApplying(false);
      notify?.(`No se pudo guardar el VDOT: ${error.message}`);
      return;
    }
    notify?.(`VDOT ${vdot} guardado. Recalculando los ritmos de los entrenos futuros…`);
    const out = await resyncPacesAfterEvaluation(athlete.id);
    if (out.ok && out.recalculated) {
      notify?.(`Ritmos actualizados a VDOT ${out.target}: ${out.recalculated} sesiones hasta el ${out.until}`);
      sendPaceUpdatePushToAthlete({
        athleteUserId: athlete.user_id,
        testLabel: "análisis de tus últimos entrenos",
        prevVdot: suggestion.current,
        measuredVdot: vdot,
        targetVdot: out.target,
        count: out.recalculated,
      }).catch(() => {});
    } else if (!out.ok) {
      notify?.(`VDOT guardado, pero no se pudieron recalcular los ritmos: ${out.reason}`);
    }
    setApplying(false);
    onApplied?.({ vdot, created_at: new Date().toISOString() });
  }, [suggestion, athlete, applying, coachUserId, notify, onApplied]);

  return { suggestion, apply, dismiss, applying };
}
