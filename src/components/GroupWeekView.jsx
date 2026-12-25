import React, { useMemo, useState } from "react";
import { useAthleteGroups } from "../lib/useAthleteGroups";

const DAYS = ["Lu", "Ma", "Mi", "Ju", "Vi", "Sá", "Do"];
const kmOf = (w) => Number(w.actual_distance_km) > 0 ? Number(w.actual_distance_km) : Number(w.manual_distance_km) > 0 ? Number(w.manual_distance_km) : null;

/**
 * Semana de un grupo (o de todos): una fila por atleta, una columna por día,
 * con el entreno, sus km y si ya está hecho. Usa los entrenos que el panel ya cargó.
 */
export default function GroupWeekView({ athletes, weekWorkouts, weekStartYmd, todayYmd, onOpenAthlete, onOpenWorkout = null, unplanned = [], onOpenUnplanned = null }) {
  const { groups } = useAthleteGroups(true);
  const [groupId, setGroupId] = useState("all");
  const days = useMemo(() => {
    const [y, m, d] = weekStartYmd.split("-").map(Number);
    return Array.from({ length: 7 }, (_, i) => new Date(Date.UTC(y, m - 1, d + i)).toISOString().slice(0, 10));
  }, [weekStartYmd]);
  const shown = useMemo(() => {
    if (groupId === "all") return athletes || [];
    const g = groups.find((x) => String(x.id) === groupId);
    const ids = new Set((g?.athlete_ids || []).map(String));
    return (athletes || []).filter((a) => ids.has(String(a.id)));
  }, [athletes, groups, groupId]);
  const cell = (aid, day) => (weekWorkouts || []).filter((w) => String(w.athlete_id) === String(aid) && String(w.scheduled_date).slice(0, 10) === day);

  if (!(athletes || []).length) return null;
  return (
    <div className="pf-groupweek">
      <div className="pf-groupweek-head">
        <b>Semana por atleta</b>
        <select value={groupId} onChange={(e) => setGroupId(e.target.value)} aria-label="Grupo">
          <option value="all">Todos ({(athletes || []).length})</option>
          {groups.map((g) => <option key={g.id} value={String(g.id)}>👥 {g.name}</option>)}
        </select>
      </div>
      <div className="pf-groupweek-scroll">
        <table>
          <thead>
            <tr>
              <th />
              {days.map((d, i) => <th key={d} className={d === todayYmd ? "is-today" : ""}>{DAYS[i]} {Number(d.slice(8))}</th>)}
            </tr>
          </thead>
          <tbody>
            {shown.map((a) => (
              <tr key={a.id}>
                <th><button type="button" onClick={() => onOpenAthlete?.(a)}>{String(a.name || "").split(" ")[0]}</button></th>
                {days.map((d) => {
                  const ws = cell(a.id, d);
                  return (
                    <td key={d} className={d === todayYmd ? "is-today" : ""}>
                      {ws.map((w) => {
                        const k = kmOf(w);
                        const state = w.done || k ? "done" : d < todayYmd ? "missed" : "planned";
                        return (
                          <button
                            key={w.id}
                            type="button"
                            className={`w is-${state}`}
                            title={`${w.title} · toca para ver el menú`}
                            onClick={(e) => (onOpenWorkout ? onOpenWorkout(a, w, { x: e.clientX, y: e.clientY }) : onOpenAthlete?.(a))}
                          >
                            <span className="t">{w.title}</span>
                            <span className="k">{k ? `${k.toFixed(1)} km ✓` : w.total_km ? `${Number(w.total_km).toFixed(1)} km` : ""}</span>
                          </button>
                        );
                      })}
                      {(unplanned || [])
                        .filter((u) => String(u.athlete_id) === String(a.id) && String(u.activity_date).slice(0, 10) === d)
                        .map((u) => (
                          <button
                            key={`u-${u.id}`}
                            type="button"
                            className="w is-free"
                            title="Carrera sin entreno programado · toca para ver el detalle"
                            onClick={() => (onOpenUnplanned ? onOpenUnplanned(a, u) : onOpenAthlete?.(a))}
                          >
                            <span className="t">🏃 Sin programar</span>
                            <span className="k">{Number(u.distance_km) > 0 ? `${Number(u.distance_km).toFixed(1)} km` : ""}</span>
                          </button>
                        ))}
                    </td>
                  );
                })}
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </div>
  );
}
