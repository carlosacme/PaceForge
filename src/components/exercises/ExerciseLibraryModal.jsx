import React, { useMemo, useState } from "react";
import "./exercises.css";
import StickFigure from "./StickFigure";
import RoutinePlayer from "./RoutinePlayer";
import Icon from "../shared/Icon";
import AthleteGroupChips from "../shared/AthleteGroupChips";
import { CATEGORIES, EXERCISES, EXERCISE_BY_ID, LEVELS } from "../../lib/exercises/catalog";
import { ROUTINES, amountText, routineMinutes, routineWorkoutRow } from "../../lib/exercises/routines";
import { insertAssignedWorkouts, formatLocalYMD } from "../shared/appShared";

const addDays = (ymd, n) => {
  const [y, m, d] = ymd.split("-").map(Number);
  return formatLocalYMD(new Date(y, m - 1, d + n));
};

function RoutineCard({ r, mode, onPlay, onAssign, open, onToggle }) {
  return (
    <div className="pf-ex-routine">
      <button type="button" className="pf-ex-routine-head" onClick={onToggle} aria-expanded={open}>
        <div>
          <b>{r.name}</b>
          <span>{LEVELS[r.level]} · ≈ {routineMinutes(r)} min · {r.items.length} ejercicios</span>
        </div>
        <span aria-hidden>{open ? "▲" : "▼"}</span>
      </button>
      {open ? (
        <div className="pf-ex-routine-body">
          <p>{r.blurb}</p>
          <ol>
            {r.items.map((i, k) => {
              const e = EXERCISE_BY_ID[i.id];
              return <li key={k}><b>{e.name}</b> — {i.sets} × {amountText(e, i.amount)}</li>;
            })}
          </ol>
          <div style={{ display: "flex", gap: 8, flexWrap: "wrap" }}>
            <button type="button" className={mode === "coach" ? "pf-btn" : "pf-btn-primary"} onClick={() => onPlay(r)}>▶ {mode === "coach" ? "Probar" : "Empezar ahora"}</button>
            {mode === "coach" ? <button type="button" className="pf-btn-primary" onClick={() => onAssign(r)}>Asignar</button> : null}
          </div>
        </div>
      ) : null}
    </div>
  );
}

function AssignPanel({ routine, athletes, preselectedIds, coachId, notify, onDone, onCancel }) {
  const [date, setDate] = useState(addDays(formatLocalYMD(new Date()), 1));
  const [weeks, setWeeks] = useState(1);
  const [ids, setIds] = useState(preselectedIds || []);
  const [saving, setSaving] = useState(false);
  const toggle = (id) => setIds((p) => (p.includes(String(id)) ? p.filter((x) => x !== String(id)) : [...p, String(id)]));
  const save = async () => {
    if (!ids.length || !date) return;
    setSaving(true);
    const rows = [];
    const realId = (id) => (athletes || []).find((a) => String(a.id) === String(id))?.id ?? id;
    for (const id of ids) for (let k = 0; k < weeks; k += 1) rows.push(routineWorkoutRow({ routine, athleteId: realId(id), coachId, date: addDays(date, 7 * k) }));
    const { error } = await insertAssignedWorkouts(rows);
    setSaving(false);
    if (error) {
      notify?.(`No se pudo asignar: ${error.message || error}`);
      return;
    }
    notify?.(`«${routine.name}» asignada: ${rows.length} ${rows.length === 1 ? "sesión" : "sesiones"}.`);
    onDone?.();
  };
  return (
    <div className="pf-ex-assign">
      <div style={{ fontWeight: 800 }}>Asignar «{routine.name}»</div>
      <div style={{ display: "grid", gridTemplateColumns: "1fr 1fr", gap: 10 }}>
        <label><span>Fecha</span><input type="date" value={date} onChange={(e) => setDate(e.target.value)} /></label>
        <label><span>Repetir cada semana</span>
          <select value={weeks} onChange={(e) => setWeeks(Number(e.target.value))}>
            {[1, 2, 3, 4, 6, 8].map((n) => <option key={n} value={n}>{n === 1 ? "Solo esa fecha" : `${n} semanas`}</option>)}
          </select>
        </label>
      </div>
      {athletes?.length > 1 ? (
        <>
          <AthleteGroupChips athletes={athletes} selectedIds={ids} onSelect={(sel) => setIds(sel.map(String))} />
          <div className="pf-ex-athletes">
            {athletes.map((a) => (
              <label key={a.id}><input type="checkbox" checked={ids.includes(String(a.id))} onChange={() => toggle(a.id)} /> {a.name}</label>
            ))}
          </div>
        </>
      ) : null}
      <div style={{ display: "flex", gap: 8, justifyContent: "flex-end" }}>
        <button type="button" className="pf-btn" onClick={onCancel}>Cancelar</button>
        <button type="button" className="pf-btn-primary" disabled={!ids.length || saving} onClick={save}>
          {saving ? "Asignando…" : `Asignar${ids.length > 1 ? ` a ${ids.length}` : ""}`}
        </button>
      </div>
    </div>
  );
}

/**
 * Ejercicios en casa: rutinas armadas y biblioteca de ejercicios con
 * ilustración animada. El atleta las hace en modo guiado; el coach las asigna.
 */
export default function ExerciseLibraryModal({ mode = "athlete", athletes = [], preselectedAthleteId = null, coachId = null, notify, onClose, onAssigned }) {
  const [tab, setTab] = useState("routines");
  const [cat, setCat] = useState("all");
  const [openId, setOpenId] = useState(ROUTINES[0].id);
  const [openEx, setOpenEx] = useState(null);
  const [playing, setPlaying] = useState(null);
  const [assigning, setAssigning] = useState(null);
  const exercises = useMemo(() => EXERCISES.filter((e) => cat === "all" || e.category === cat), [cat]);

  if (playing) {
    return (
      <RoutinePlayer
        title={playing.name}
        items={playing.items}
        warmupMin={playing.warmup ? Math.min(playing.warmup, 5) : 0}
        onClose={() => setPlaying(null)}
      />
    );
  }

  return (
    <div className="pf-ex-overlay" onMouseDown={(e) => { if (e.target === e.currentTarget) onClose?.(); }}>
      <div className="pf-ex-sheet" role="dialog" aria-modal="true" aria-label="Ejercicios en casa">
        <div className="pf-ex-head">
          <div>
            <div className="t">Ejercicios en casa</div>
            <div className="s">Pliometría, fuerza, core y movilidad · sin equipo</div>
          </div>
          <button type="button" className="pf-btn" aria-label="Cerrar" onClick={onClose} style={{ width: 40, padding: 0 }}><Icon name="x" size={16} /></button>
        </div>
        <div className="pf-seg" role="group" aria-label="Sección" style={{ margin: "0 16px" }}>
          <button type="button" aria-pressed={tab === "routines"} onClick={() => setTab("routines")}>Rutinas</button>
          <button type="button" aria-pressed={tab === "exercises"} onClick={() => setTab("exercises")}>Ejercicios</button>
        </div>
        <div className="pf-ex-body">
          {tab === "routines" ? (
            assigning ? (
              <AssignPanel
                routine={assigning}
                athletes={athletes}
                preselectedIds={preselectedAthleteId != null ? [String(preselectedAthleteId)] : []}
                coachId={coachId}
                notify={notify}
                onCancel={() => setAssigning(null)}
                onDone={() => { setAssigning(null); onAssigned?.(); }}
              />
            ) : ROUTINES.map((r) => (
              <RoutineCard
                key={r.id}
                r={r}
                mode={mode}
                open={openId === r.id}
                onToggle={() => setOpenId(openId === r.id ? null : r.id)}
                onPlay={setPlaying}
                onAssign={setAssigning}
              />
            ))
          ) : (
            <>
              <div className="pf-ex-cats">
                <button type="button" aria-pressed={cat === "all"} onClick={() => setCat("all")}>Todos</button>
                {CATEGORIES.map((c) => (
                  <button key={c.id} type="button" aria-pressed={cat === c.id} onClick={() => setCat(c.id)}>{c.emoji} {c.label}</button>
                ))}
              </div>
              <div className="pf-ex-grid">
                {exercises.map((e) => (
                  <button key={e.id} type="button" className={`pf-ex-card${openEx === e.id ? " is-open" : ""}`} onClick={() => setOpenEx(openEx === e.id ? null : e.id)}>
                    <StickFigure poses={e.poses} size={96} title={e.name} />
                    <b>{e.name}</b>
                    <span className="lvl">{LEVELS[e.level]}{e.perSide ? " · por lado" : ""}</span>
                    {openEx === e.id ? (
                      <div className="more">
                        <div className="k">Cómo hacerlo</div>
                        <ul>{e.cues.map((c) => <li key={c}>{c}</li>)}</ul>
                        <div className="k">Evita</div>
                        <ul>{e.mistakes.map((c) => <li key={c}>{c}</li>)}</ul>
                      </div>
                    ) : null}
                  </button>
                ))}
              </div>
              <div className="pf-ex-note">Si algo duele (dolor punzante o que aumenta), para. La pliometría va con piernas frescas, nunca después de un entreno duro.</div>
            </>
          )}
        </div>
      </div>
    </div>
  );
}
