import React, { useMemo } from "react";
import { adjustPaceText, bestRunSlot, heatAdjustment, qualityTargets } from "../../lib/heatAdjust";
import { readStructure } from "../../lib/workoutStructure";

const LEVEL = {
  ok: { bg: "#f0fdf4", border: "#86efac", color: "#166534", dot: "#22c55e" },
  mild: { bg: "#fefce8", border: "#fde047", color: "#854d0e", dot: "#eab308" },
  high: { bg: "#fff7ed", border: "#fdba74", color: "#9a3412", dot: "#f97316" },
  extreme: { bg: "#fef2f2", border: "#fca5a5", color: "#991b1b", dot: "#ef4444" },
};

const hourLabel = (d, now) => {
  const h = d.getHours();
  const txt = h === 0 ? "12 a. m." : h < 12 ? `${h} a. m.` : h === 12 ? "12 m." : `${h - 12} p. m.`;
  const sameDay = d.toDateString() === now.toDateString();
  return sameDay ? `hoy ${txt}` : `mañana ${txt}`;
};
const pctTxt = (p) => `${String(p).replace(".", ",")} %`;

/**
 * Ajuste de ritmo por calor para el entreno de hoy (o mañana) y la mejor hora
 * para salir según el pronóstico. Solo con ubicación real del atleta.
 */
export default function HeatPaceCard({ weather, approximate, workout }) {
  const now = useMemo(() => new Date(), []);
  const adj = weather?.heat || (weather ? heatAdjustment(weather.temp, weather.humidity) : null);
  const best = useMemo(() => bestRunSlot(weather?.forecast || [], { now }), [weather, now]);
  const targets = useMemo(() => (workout ? qualityTargets(readStructure(workout)) : []), [workout]);
  if (!weather || approximate || !adj || !workout) return null;

  const st = LEVEL[adj.level] || LEVEL.ok;
  const strip = (weather.forecast || [])
    .map((s) => ({ d: new Date(s.time), a: heatAdjustment(s.temp, s.humidity), feels: s.feelsLike }))
    .filter((s) => s.a && s.d.getTime() >= now.getTime() - 3600000)
    .slice(0, 8);

  return (
    <div className="pf-heat" style={{ background: st.bg, borderColor: st.border, color: st.color }}>
      <div className="pf-heat-title">
        {adj.pct > 0 ? `🌡️ Con este calor, corre ~${pctTxt(adj.pct)} más lento` : "🌤️ Clima fresco: ritmos normales"}
      </div>
      <div className="pf-heat-sub">
        Ahora: {Math.round(weather.temp)}° · sensación {weather.feelsLike}° · humedad {weather.humidity} % · rocío {adj.dewC}°
      </div>
      {adj.hardNotAdvised ? (
        <div className="pf-heat-warn">Calor extremo: no hagas series fuertes ahora. Muévelas a una hora más fresca o cámbialas por un rodaje suave.</div>
      ) : null}
      {adj.pct > 0 && targets.length ? (
        <div className="pf-heat-paces">
          <div className="k">Ritmos de tu entreno {String(workout.scheduled_date) === new Date().toLocaleDateString("en-CA") ? "de hoy" : "de mañana"}, ajustados</div>
          {targets.map((t) => (
            <div key={t.pace} className="row">
              <span className="z">{t.label}</span>
              <span className="old">{t.pace}</span>
              <span className="arrow">→</span>
              <b>{adjustPaceText(t.pace, adj.pct)}</b>
            </div>
          ))}
          <div className="note">Corre por esfuerzo: si el reloj marca más lento, es el calor, no tu forma.</div>
        </div>
      ) : null}
      {best && best.adj.pct < adj.pct ? (
        <div className="pf-heat-best">
          Mejor hora para salir: <b>{hourLabel(best.d, now)}</b> ({best.adj.pct > 0 ? `~${pctTxt(best.adj.pct)}` : "sin ajuste"})
        </div>
      ) : null}
      {strip.length > 1 ? (
        <div className="pf-heat-strip" aria-label="Pronóstico por horas">
          {strip.map((s) => (
            <div key={s.d.toISOString()} className={best && s.d.getTime() === best.d.getTime() ? "is-best" : ""}>
              <span className="h">{s.d.getHours() < 12 ? `${s.d.getHours() || 12}a` : `${s.d.getHours() === 12 ? 12 : s.d.getHours() - 12}p`}</span>
              <i style={{ background: (LEVEL[s.a.level] || LEVEL.ok).dot }} />
              <span className="p">{s.a.pct > 0 ? `+${Math.round(s.a.pct)}%` : "0"}</span>
            </div>
          ))}
        </div>
      ) : null}
    </div>
  );
}
