import React, { useState } from "react";
import { THEME_OPTIONS, getThemePref, setThemePref } from "../../lib/theme";

/** Apariencia: Automático / Claro / Oscuro (se guarda en este dispositivo). */
export default function ThemeSelector({ style }) {
  const [pref, setPref] = useState(() => getThemePref());
  return (
    <div style={style}>
      <div style={{ fontSize: ".78em", fontWeight: 700, color: "#475569", marginBottom: 6 }}>Apariencia</div>
      <div className="pf-seg" role="group" aria-label="Apariencia">
        {THEME_OPTIONS.map((o) => (
          <button
            key={o.id}
            type="button"
            aria-pressed={pref === o.id}
            onClick={() => {
              setPref(o.id);
              setThemePref(o.id);
            }}
          >
            {o.label}
          </button>
        ))}
      </div>
      <div style={{ fontSize: ".72em", color: "#94a3b8", marginTop: 6 }}>
        «Automático» sigue el modo claro u oscuro de tu celular.
      </div>
    </div>
  );
}
