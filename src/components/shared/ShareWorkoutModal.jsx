import React, { useEffect, useMemo, useRef, useState } from "react";
import Icon from "./Icon";
import { drawShareCard, shareCardData, shareOrDownload } from "../../lib/shareCard";

/** Vista previa de la tarjeta del entreno y botón para compartir o guardar. */
export default function ShareWorkoutModal({ workout, vdot, athleteName, onClose }) {
  const canvasRef = useRef(null);
  const [imgUrl, setImgUrl] = useState("");
  const [status, setStatus] = useState("");
  const data = useMemo(() => (workout ? shareCardData(workout, vdot) : null), [workout, vdot]);

  useEffect(() => {
    if (!data || !canvasRef.current) return undefined;
    let cancelled = false;
    const paint = () => {
      if (cancelled || !canvasRef.current) return;
      drawShareCard(canvasRef.current, data, { athleteName });
      setImgUrl(canvasRef.current.toDataURL("image/png"));
    };
    // Esperar la fuente de la app para que el texto salga con la tipografía correcta.
    if (document.fonts?.ready) document.fonts.ready.then(paint, paint);
    else paint();
    return () => { cancelled = true; };
  }, [data, athleteName]);

  if (!workout) return null;
  const fileName = `entreno-${String(workout.scheduled_date || "").slice(0, 10) || "raf"}.png`;
  const share = async () => {
    if (!canvasRef.current) return;
    const r = await shareOrDownload(canvasRef.current, fileName);
    setStatus(r === "downloaded" ? "Imagen guardada en tus descargas." : r === "needs_update" ? "Para compartir desde la app, actualízala. Mientras, mantén presionada la imagen para guardarla." : r === "error" ? "No se pudo compartir. Mantén presionada la imagen para guardarla." : "");
  };

  return (
    <div
      style={{ position: "fixed", inset: 0, background: "rgba(15,23,42,.6)", zIndex: 10060, display: "flex", alignItems: "center", justifyContent: "center", padding: 12 }}
      onMouseDown={(e) => { if (e.target === e.currentTarget) onClose?.(); }}
    >
      <div role="dialog" aria-modal="true" aria-label="Compartir entreno" style={{ width: "min(94vw, 400px)", background: "#fff", borderRadius: 18, padding: 14, display: "grid", gap: 12, maxHeight: "94vh", overflowY: "auto" }}>
        <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center" }}>
          <div style={{ fontWeight: 900, color: "#0f172a" }}>Compartir entreno</div>
          <button type="button" className="pf-btn" aria-label="Cerrar" onClick={onClose} style={{ width: 40, padding: 0 }}><Icon name="x" size={16} /></button>
        </div>
        <canvas ref={canvasRef} style={{ display: "none" }} />
        {imgUrl ? (
          <img src={imgUrl} alt={`Tarjeta del entreno ${data?.title || ""}`} style={{ width: "100%", borderRadius: 12, display: "block" }} />
        ) : (
          <div className="pf-skel" style={{ width: "100%", aspectRatio: "4 / 5", borderRadius: 12 }} />
        )}
        <button type="button" className="pf-btn-primary" onClick={share} disabled={!imgUrl} style={{ width: "100%", minHeight: 46 }}>
          <Icon name="upload" size={18} /> Compartir imagen
        </button>
        <div style={{ fontSize: ".74em", color: "#64748b", textAlign: "center" }}>
          {status || "Para Instagram o WhatsApp. Si tu teléfono no abre el menú de compartir, la imagen se guarda en descargas."}
        </div>
      </div>
    </div>
  );
}
