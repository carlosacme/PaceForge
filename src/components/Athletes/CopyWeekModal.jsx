import React, { useEffect, useMemo, useState } from "react";
import { supabase } from "../../lib/supabase";
import { mondayOf, addDaysYmd } from "../../lib/calendarDates";
import { workoutsOfWeek, buildCopiedWeekRows, copyConflicts } from "../../lib/copyWeek";
import { insertAssignedWorkouts, sendWorkoutAssignmentPushToAthlete, formatLocalYMD } from "../shared/appShared";
import Icon from "../shared/Icon";

const label = { display: "flex", flexDirection: "column", gap: 4, fontSize: ".74em", fontWeight: 700, color: "#475569" };
const field = { border: "1px solid #e2e8f0", borderRadius: 10, padding: "9px 10px", fontFamily: "inherit", fontSize: "1em", color: "#0f172a", background: "#fff" };
const fmtDay = (ymd) => {
  const [y, m, d] = ymd.split("-").map(Number);
  return new Date(y, m - 1, d).toLocaleDateString("es", { weekday: "short", day: "numeric", month: "short" });
};

/**
 * Copia la semana visible de un atleta a otros atletas. No borra nada: si un
 * destino ya tiene entreno ese día, se avisa y la copia se suma.
 */
export default function CopyWeekModal({ athlete, athletes, coachId, sourceVdot, notify, onClose, onCopied }) {
  const [monday, setMonday] = useState(() => formatLocalYMD(mondayOf(new Date())));
  const [weekRows, setWeekRows] = useState(null);
  const [offsetWeeks, setOffsetWeeks] = useState(0);
  const [targetIds, setTargetIds] = useState([]);
  const [adjust, setAdjust] = useState(true);
  const [vdotById, setVdotById] = useState({});
  const [existing, setExisting] = useState([]);
  const [saving, setSaving] = useState(false);

  const others = useMemo(
    () => (athletes || []).filter((a) => String(a.id) !== String(athlete?.id)).sort((a, b) => String(a.name).localeCompare(String(b.name))),
    [athletes, athlete?.id],
  );
  const targets = useMemo(() => others.filter((a) => targetIds.includes(String(a.id))), [others, targetIds]);
  const dayOffset = offsetWeeks * 7;
  const targetMonday = addDaysYmd(monday, dayOffset);

  // Entrenos de la semana de origen.
  useEffect(() => {
    let cancelled = false;
    if (!athlete?.id) return undefined;
    supabase
      .from("workouts")
      .select("id, scheduled_date, title, type, total_km, duration_min, description, structure, generated_with_vdot, library_id")
      .eq("athlete_id", athlete.id)
      .gte("scheduled_date", monday)
      .lte("scheduled_date", addDaysYmd(monday, 6))
      .then(({ data, error }) => { if (!cancelled) setWeekRows(error ? [] : workoutsOfWeek(data || [], monday)); });
    return () => { cancelled = true; };
  }, [athlete?.id, monday]);

  const targetKey = targetIds.join(",");
  // VDOT actual de cada destino (última evaluación) y lo que ya tienen esa semana.
  useEffect(() => {
    let cancelled = false;
    const ids = targetKey ? targetKey.split(",") : [];
    if (!ids.length) return undefined;
    (async () => {
      const [ev, wk] = await Promise.all([
        supabase.from("athlete_evaluations").select("athlete_id, vdot, created_at").in("athlete_id", ids).order("created_at", { ascending: false }),
        supabase.from("workouts").select("athlete_id, scheduled_date").in("athlete_id", ids).gte("scheduled_date", targetMonday).lte("scheduled_date", addDaysYmd(targetMonday, 6)),
      ]);
      if (cancelled) return;
      const v = {};
      for (const r of ev.data || []) {
        const n = Number(r.vdot);
        if (v[r.athlete_id] == null && Number.isFinite(n) && n > 0) v[r.athlete_id] = n;
      }
      setVdotById(v);
      setExisting(wk.data || []);
    })();
    return () => { cancelled = true; };
  }, [targetKey, targetMonday]);

  const rows = useMemo(
    () => buildCopiedWeekRows({
      sourceWorkouts: weekRows || [],
      sourceVdot,
      targets: targets.map((a) => ({ athlete: a, vdot: vdotById[a.id] ?? null })),
      dayOffset,
      coachId,
      adjustPaces: adjust,
    }),
    [weekRows, sourceVdot, targets, vdotById, dayOffset, coachId, adjust],
  );
  const conflicts = useMemo(() => copyConflicts(rows, existing), [rows, existing]);

  const toggle = (id) => setTargetIds((prev) => (prev.includes(id) ? prev.filter((x) => x !== id) : [...prev, id]));
  const allOn = others.length > 0 && targetIds.length === others.length;

  const copy = async () => {
    if (!rows.length || !coachId) return;
    setSaving(true);
    const { error } = await insertAssignedWorkouts(rows);
    setSaving(false);
    if (error) {
      notify?.(`No se pudo copiar la semana: ${error.message}`);
      return;
    }
    const perWeek = weekRows?.length || 0;
    await Promise.all(targets.map((a) => sendWorkoutAssignmentPushToAthlete({
      athleteUserId: a.user_id,
      scheduledDate: targetMonday,
      body: `Tu coach cargó ${perWeek} ${perWeek === 1 ? "entreno" : "entrenos"} para la semana del ${fmtDay(targetMonday)}.`,
    }).catch(() => {})));
    notify?.(`Semana copiada a ${targets.length} ${targets.length === 1 ? "atleta" : "atletas"} (${rows.length} entrenos)`);
    onCopied?.(targets.map((a) => a.id));
    onClose?.();
  };

  return (
    <div
      style={{ position: "fixed", inset: 0, background: "rgba(15,23,42,.45)", zIndex: 10005, display: "flex", alignItems: "center", justifyContent: "center", padding: 12 }}
      onMouseDown={(e) => { if (e.target === e.currentTarget) onClose?.(); }}
    >
      <div role="dialog" aria-modal="true" aria-label="Copiar semana" style={{ width: "min(96vw, 620px)", maxHeight: "92vh", background: "#fff", borderRadius: 16, display: "flex", flexDirection: "column", overflow: "hidden" }}>
        <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between", gap: 10, padding: "14px 18px", borderBottom: "1px solid #e2e8f0" }}>
          <div>
            <div style={{ fontWeight: 800, fontSize: "1.02em", color: "#0f172a" }}>Copiar semana · {athlete?.name}</div>
            <div style={{ fontSize: ".76em", color: "#475569" }}>Los ritmos se ajustan al VDOT de cada atleta.</div>
          </div>
          <button type="button" onClick={onClose} aria-label="Cerrar" className="pf-btn" style={{ width: 40, padding: 0 }}><Icon name="x" size={16} /></button>
        </div>

        <div style={{ padding: "14px 18px", overflowY: "auto", flex: "1 1 auto", display: "flex", flexDirection: "column", gap: 14 }}>
          <div>
            <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between", gap: 8 }}>
              <button type="button" className="pf-btn" aria-label="Semana anterior" onClick={() => setMonday((m) => addDaysYmd(m, -7))} style={{ width: 40, padding: 0 }}>‹</button>
              <div style={{ fontWeight: 800, color: "#0f172a", fontSize: ".92em", textAlign: "center" }}>
                Semana del {fmtDay(monday)} al {fmtDay(addDaysYmd(monday, 6))}
              </div>
              <button type="button" className="pf-btn" aria-label="Semana siguiente" onClick={() => setMonday((m) => addDaysYmd(m, 7))} style={{ width: 40, padding: 0 }}>›</button>
            </div>
            <div style={{ marginTop: 10, display: "grid", gap: 6 }}>
              {weekRows == null ? (
                <div style={{ color: "#94a3b8", fontSize: ".84em" }}>Leyendo la semana…</div>
              ) : weekRows.length === 0 ? (
                <div style={{ color: "#94a3b8", fontSize: ".84em" }}>{athlete?.name} no tiene entrenos esta semana. Cambia de semana con las flechas.</div>
              ) : (
                weekRows.map((w) => (
                  <div key={w.id} style={{ display: "flex", justifyContent: "space-between", gap: 10, padding: "8px 10px", background: "var(--pf-bg-muted)", borderRadius: 10, fontSize: ".84em" }}>
                    <span style={{ color: "#475569", minWidth: 92, textTransform: "capitalize" }}>{fmtDay(String(w.scheduled_date).slice(0, 10))}</span>
                    <span style={{ flex: 1, fontWeight: 700, color: "#0f172a" }}>{w.title}</span>
                    <span className="pf-num" style={{ color: "#64748b" }}>{Number(w.total_km) ? `${w.total_km} km` : ""}</span>
                  </div>
                ))
              )}
            </div>
          </div>

          <label style={label}>
            Copiar a
            <select value={offsetWeeks} onChange={(e) => setOffsetWeeks(Number(e.target.value))} style={field}>
              <option value={0}>La misma semana</option>
              <option value={1}>La semana siguiente</option>
              <option value={2}>En 2 semanas</option>
              <option value={3}>En 3 semanas</option>
              <option value={4}>En 4 semanas</option>
            </select>
          </label>

          <div>
            <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", marginBottom: 6 }}>
              <span style={{ fontSize: ".74em", fontWeight: 700, color: "#475569" }}>Atletas ({targetIds.length})</span>
              <button type="button" className="pf-btn" style={{ minHeight: 32, fontSize: ".76em" }} onClick={() => setTargetIds(allOn ? [] : others.map((a) => String(a.id)))}>
                {allOn ? "Quitar todos" : "Seleccionar todos"}
              </button>
            </div>
            <div style={{ display: "grid", gap: 4, maxHeight: 240, overflowY: "auto", border: "1px solid #e2e8f0", borderRadius: 12, padding: 6 }}>
              {others.length === 0 ? (
                <div style={{ color: "#94a3b8", fontSize: ".84em", padding: 8 }}>No tienes otros atletas.</div>
              ) : others.map((a) => {
                const on = targetIds.includes(String(a.id));
                const v = vdotById[a.id];
                const c = conflicts[a.id];
                return (
                  <label key={a.id} style={{ display: "flex", alignItems: "center", gap: 10, padding: "8px 8px", borderRadius: 8, background: on ? "var(--pf-primary-soft)" : "transparent", cursor: "pointer", fontSize: ".86em" }}>
                    <input type="checkbox" checked={on} onChange={() => toggle(String(a.id))} />
                    <span style={{ flex: 1, fontWeight: 700, color: "#0f172a" }}>{a.name}</span>
                    {on ? (
                      <span style={{ fontSize: ".8em", color: c ? "var(--pf-warning)" : "#64748b", textAlign: "right" }}>
                        {v ? `VDOT ${v.toFixed(1)}` : "sin VDOT"}
                        {c ? ` · ya tiene ${c} ${c === 1 ? "día" : "días"} con entreno` : ""}
                      </span>
                    ) : null}
                  </label>
                );
              })}
            </div>
          </div>

          <label style={{ display: "flex", alignItems: "center", gap: 8, fontSize: ".84em", color: "#334155" }}>
            <input type="checkbox" checked={adjust} onChange={(e) => setAdjust(e.target.checked)} />
            Ajustar ritmos al VDOT de cada atleta (si no tiene evaluación, se copian igual)
          </label>
          {Object.keys(conflicts).length ? (
            <div style={{ fontSize: ".8em", color: "var(--pf-warning)", background: "var(--pf-warning-soft)", border: "1px solid #fde68a", borderRadius: 10, padding: "8px 10px" }}>
              Algunos atletas ya tienen entrenos esos días. No se borra nada: la copia se suma y luego puedes eliminar lo que sobre.
            </div>
          ) : null}
        </div>

        <div style={{ display: "flex", justifyContent: "flex-end", gap: 8, padding: "12px 18px", borderTop: "1px solid #e2e8f0" }}>
          <button type="button" className="pf-btn" onClick={onClose}>Cancelar</button>
          <button type="button" className="pf-btn-primary" disabled={saving || !rows.length} onClick={copy} style={{ opacity: saving || !rows.length ? 0.55 : 1 }}>
            {saving ? "Copiando…" : rows.length ? `Copiar ${rows.length} ${rows.length === 1 ? "entreno" : "entrenos"}` : "Copiar"}
          </button>
        </div>
      </div>
    </div>
  );
}
