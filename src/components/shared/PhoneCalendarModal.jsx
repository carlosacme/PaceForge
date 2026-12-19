import React, { useEffect, useState } from "react";
import { supabase } from "../../lib/supabase";
import Icon from "./Icon";
import "../exercises/exercises.css";

/**
 * Suscribir el plan al calendario del celular (Google, iPhone, Outlook).
 * El enlace es privado: lleva un token firmado del atleta.
 */
export default function PhoneCalendarModal({ athleteId, onClose }) {
  const [link, setLink] = useState({ loading: true, url: "", webcal: "", error: "" });
  const [copied, setCopied] = useState(false);

  useEffect(() => {
    let alive = true;
    (async () => {
      try {
        const { data: { session } } = await supabase.auth.getSession();
        const r = await fetch("/api/integrations", {
          method: "POST",
          headers: { "Content-Type": "application/json", Authorization: `Bearer ${session?.access_token}` },
          body: JSON.stringify({ action: "ics-link", athlete_id: athleteId }),
        });
        const d = await r.json().catch(() => ({}));
        if (!alive) return;
        if (!r.ok || !d?.url) setLink({ loading: false, url: "", webcal: "", error: d?.error || "No se pudo crear el enlace." });
        else setLink({ loading: false, url: d.url, webcal: d.webcal, error: "" });
      } catch {
        if (alive) setLink({ loading: false, url: "", webcal: "", error: "No se pudo conectar. Revisa tu internet." });
      }
    })();
    return () => { alive = false; };
  }, [athleteId]);

  const copy = async () => {
    try {
      await navigator.clipboard.writeText(link.url);
      setCopied(true);
      setTimeout(() => setCopied(false), 2500);
    } catch { /* sin portapapeles */ }
  };
  const google = link.webcal ? `https://calendar.google.com/calendar/r?cid=${encodeURIComponent(link.webcal)}` : "";

  return (
    <div className="pf-ex-overlay" onMouseDown={(e) => { if (e.target === e.currentTarget) onClose?.(); }}>
      <div className="pf-ex-sheet pf-phonecal" role="dialog" aria-modal="true" aria-label="Plan en el calendario del celular" style={{ width: "min(96vw, 460px)" }}>
        <div className="pf-ex-head">
          <div>
            <div className="t">Tu plan en el calendario del celular</div>
            <div className="s">Se actualiza solo cuando tu coach cambia algo</div>
          </div>
          <button type="button" className="pf-btn" aria-label="Cerrar" onClick={onClose} style={{ width: 40, padding: 0 }}><Icon name="x" size={16} /></button>
        </div>
        <div className="pf-ex-body">
          {link.loading ? <div style={{ padding: 20, textAlign: "center", color: "#64748b" }}>Creando tu enlace…</div> : null}
          {link.error ? <div className="pf-ex-note">{link.error}</div> : null}
          {link.url ? (
            <>
              <a className="pf-btn-primary pf-phonecal-btn" href={google} target="_blank" rel="noopener noreferrer">Añadir a Google Calendar</a>
              <a className="pf-btn pf-phonecal-btn" href={link.webcal}>Añadir en iPhone / Outlook</a>
              <button type="button" className="pf-btn pf-phonecal-btn" onClick={copy}>{copied ? "✓ Enlace copiado" : "Copiar enlace"}</button>
              <ul className="pf-phonecal-tips">
                <li>Cada entreno aparece como evento de todo el día, con sus pasos y ritmos.</li>
                <li>Google Calendar tarda unas horas en traer los cambios; el iPhone, según su ajuste de «Obtener datos».</li>
                <li>El enlace es solo tuyo: no lo publiques.</li>
              </ul>
            </>
          ) : null}
        </div>
      </div>
    </div>
  );
}
