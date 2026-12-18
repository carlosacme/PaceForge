import React, { useEffect, useRef, useState } from "react";
import { supabase } from "../../lib/supabase";

/**
 * Notas privadas del coach sobre el atleta (lesiones, contexto, acuerdos).
 * Se guardan solas al dejar de escribir. El atleta no las ve.
 */
export default function CoachPrivateNotes({ athleteId, coachId }) {
  const [state, setState] = useState({ id: null, body: "", loaded: false });
  const [status, setStatus] = useState("");
  const timer = useRef(null);
  const lastSaved = useRef("");

  useEffect(() => {
    let cancelled = false;
    if (!athleteId || !coachId) return undefined;
    supabase.from("coach_notes").select("body, updated_at").eq("athlete_id", athleteId).eq("coach_id", coachId).maybeSingle()
      .then(({ data }) => {
        if (cancelled) return;
        lastSaved.current = data?.body || "";
        setState({ id: athleteId, body: data?.body || "", loaded: true });
        setStatus(data?.updated_at ? `Guardado ${new Date(data.updated_at).toLocaleDateString("es", { day: "numeric", month: "short" })}` : "");
      }, () => {});
    return () => { cancelled = true; clearTimeout(timer.current); };
  }, [athleteId, coachId]);

  const save = async (body) => {
    if (body === lastSaved.current) return;
    setStatus("Guardando…");
    const { error } = await supabase.from("coach_notes").upsert(
      { athlete_id: athleteId, coach_id: coachId, body, updated_at: new Date().toISOString() },
      { onConflict: "athlete_id,coach_id" },
    );
    if (error) {
      setStatus(`No se pudo guardar: ${error.message}`);
      return;
    }
    lastSaved.current = body;
    setStatus("Guardado");
  };

  const onChange = (e) => {
    const body = e.target.value.slice(0, 5000);
    setState((s) => ({ ...s, body }));
    clearTimeout(timer.current);
    timer.current = setTimeout(() => save(body), 900);
  };

  if (!state.loaded || state.id !== athleteId) return null;
  return (
    <details className="pf-intake pf-coach-notes" open={Boolean(state.body)}>
      <summary>🔒 Notas privadas <span>· solo tú las ves</span></summary>
      <textarea
        value={state.body}
        onChange={onChange}
        onBlur={() => { clearTimeout(timer.current); save(state.body); }}
        placeholder="Lesiones, contexto personal, acuerdos, cómo responde a la carga…"
        rows={4}
        aria-label="Notas privadas del coach"
      />
      <div className="st">{status}</div>
    </details>
  );
}
