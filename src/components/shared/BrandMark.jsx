import React from "react";

/**
 * Logo + nombre completo de la app. Nunca se corta: tamaño y espaciado
 * calculados para caber en la barra lateral (240 px) y en un celular (360 px).
 */
export default function BrandMark({ subtitle = null, size = "md", dark = false, style }) {
  const s = size === "sm" ? { img: 30, font: 14.5, sub: 9.5 } : { img: 34, font: 15.5, sub: 10 };
  return (
    <div style={{ display: "flex", alignItems: "center", gap: 10, minWidth: 0, ...style }}>
      <img
        src="/pwa-192.png"
        alt=""
        aria-hidden="true"
        style={{ width: s.img, height: s.img, borderRadius: 9, objectFit: "cover", flexShrink: 0 }}
      />
      <div style={{ minWidth: 0, lineHeight: 1.1 }}>
        <div
          aria-label="RunningApexFlow"
          style={{ fontSize: s.font, fontWeight: 900, letterSpacing: ".01em", whiteSpace: "nowrap", color: dark ? "#f8fafc" : "#0f172a" }}
        >
          RUNNING<span style={{ color: "#ea580c" }}>APEX</span>FLOW
        </div>
        {subtitle ? (
          <div style={{ fontSize: s.sub, fontWeight: 700, letterSpacing: ".1em", textTransform: "uppercase", color: dark ? "#94a3b8" : "#64748b", marginTop: 3, whiteSpace: "nowrap" }}>
            {subtitle}
          </div>
        ) : null}
      </div>
    </div>
  );
}
