import React, { useEffect, useRef, useState } from "react";
import Icon from "./Icon";
import { supabase } from "../../lib/supabase";
import { drawYearRecapCard, yearRecapData } from "../../lib/yearRecap";
import { shareOrDownload } from "../../lib/shareCard";

const COLS = "id,scheduled_date,type,done,actual_distance_km,actual_duration_min,actual_avg_pace_s,manual_distance_km,manual_duration_min";

/** Resumen del año del atleta: carga sus entrenos del año y arma la tarjeta. */
export default function YearRecapModal({ athleteId, athleteName, year, onClose }) {
  const canvasRef = useRef(null);
  const [data, setData] = useState(null);
  const [imgUrl, setImgUrl] = useState("");
  const [status, setStatus] = useState("");
  const [error, setError] = useState("");

  useEffect(() => {
    let cancelled = false;
    (async () => {
      const [{ data: w, error: e1 }, { data: ev }] = await Promise.all([
        supabase.from("workouts").select(COLS).eq("athlete_id", athleteId)
          .gte("scheduled_date", `${year}-01-01`).lte("scheduled_date", `${year}-12-31`),
        supabase.from("athlete_evaluations").select("vdot,created_at").eq("athlete_id", athleteId),
      ]);
      if (cancelled) return;
      if (e1) {
        setError("No se pudieron cargar los entrenos del año.");
        return;
      }
      setData(yearRecapData({ workouts: w || [], evaluations: ev || [], year }));
    })();
    return () => { cancelled = true; };
  }, [athleteId, year]);

  useEffect(() => {
    if (!data || !canvasRef.current || !data.runs) return undefined;
    let cancelled = false;
    const paint = () => {
      if (cancelled || !canvasRef.current) return;
      drawYearRecapCard(canvasRef.current, data, { athleteName });
      setImgUrl(canvasRef.current.toDataURL("image/png"));
    };
    if (document.fonts?.ready) document.fonts.ready.then(paint, paint);
    else paint();
    return () => { cancelled = true; };
  }, [data, athleteName]);

  const share = async () => {
    if (!canvasRef.current) return;
    const r = await shareOrDownload(canvasRef.current, `mi-${year}-runningapexflow.png`);
    setStatus(r === "downloaded" ? "Imagen guardada en tus descargas." : r === "needs_update" ? "Para compartir desde la app, actualízala. Mientras, mantén presionada la imagen para guardarla." : r === "error" ? "No se pudo compartir. Mantén presionada la imagen para guardarla." : "");
  };

  return (
    <div
      style={{ position: "fixed", inset: 0, background: "rgba(15,23,42,.6)", zIndex: 10060, display: "flex", alignItems: "center", justifyContent: "center", padding: 12 }}
      onMouseDown={(e) => { if (e.target === e.currentTarget) onClose?.(); }}
    >
      <div role="dialog" aria-modal="true" aria-label={`Resumen ${year}`} style={{ width: "min(94vw, 400px)", background: "#fff", borderRadius: 18, padding: 14, display: "grid", gap: 12, maxHeight: "94vh", overflowY: "auto" }}>
        <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center" }}>
          <div style={{ fontWeight: 900, color: "#0f172a" }}>Tu {year} corriendo</div>
          <button type="button" className="pf-btn" aria-label="Cerrar" onClick={onClose} style={{ width: 40, padding: 0 }}><Icon name="x" size={16} /></button>
        </div>
        <canvas ref={canvasRef} style={{ display: "none" }} />
        {error ? <div style={{ color: "#b91c1c", fontSize: ".85em" }}>{error}</div> : null}
        {data && !data.runs ? (
          <div style={{ color: "#64748b", fontSize: ".88em" }}>Todavía no hay entrenos con datos en {year}.</div>
        ) : imgUrl ? (
          <img src={imgUrl} alt={`Resumen ${year}: ${data?.km} km`} style={{ width: "100%", borderRadius: 12, display: "block" }} />
        ) : !error ? (
          <div className="pf-skel" style={{ width: "100%", aspectRatio: "4 / 5", borderRadius: 12 }} />
        ) : null}
        {imgUrl ? (
          <button type="button" className="pf-btn-primary" onClick={share} style={{ width: "100%", minHeight: 46 }}>
            <Icon name="upload" size={18} /> Compartir mi {year}
          </button>
        ) : null}
        {status ? <div style={{ fontSize: ".74em", color: "#64748b", textAlign: "center" }}>{status}</div> : null}
      </div>
    </div>
  );
}
