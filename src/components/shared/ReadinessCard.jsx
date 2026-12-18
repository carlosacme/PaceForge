import React from "react";
import { READINESS_COLOR, READINESS_LABEL, readinessAdvice } from "../../lib/readiness";

/** Disposición del día (VFC, pulso en reposo, sueño). Verde: línea corta; amarillo/rojo: detalle. */
export default function ReadinessCard({ readiness, hasQualityToday = false, audience = "coach" }) {
  if (!readiness) return null;
  const c = READINESS_COLOR[readiness.status];
  const m = readiness.metrics || {};
  const facts = [
    m.hrv ? `VFC ${m.hrv.today} (prom. ${m.hrv.base})` : null,
    m.rhr ? `Pulso reposo ${m.rhr.today} (prom. ${m.rhr.base})` : null,
    m.sleepH ? `Sueño ${String(m.sleepH).replace(".", ",")} h` : null,
  ].filter(Boolean);
  if (readiness.status === "green") {
    return (
      <div className="pf-ready is-green">
        <i style={{ background: c }} />
        <b>Disposición: lista</b>
        <span>{facts.join(" · ")}</span>
      </div>
    );
  }
  const advice = readinessAdvice(readiness, hasQualityToday);
  return (
    <div className={`pf-ready is-${readiness.status}`}>
      <div className="head">
        <i style={{ background: c }} />
        <b>{audience === "athlete" ? "Tu disposición hoy" : "Disposición hoy"}: {READINESS_LABEL[readiness.status].toLowerCase()}</b>
      </div>
      <div className="flags">{readiness.flags.join(" · ")}</div>
      {advice ? <div className="advice">{audience === "athlete" ? advice.replace("Cambia", "Considera cambiar") : advice}</div> : null}
      {facts.length ? <div className="facts">{facts.join(" · ")}</div> : null}
    </div>
  );
}
