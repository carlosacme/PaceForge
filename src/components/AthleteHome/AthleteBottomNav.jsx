import React from "react";
import Icon from "../shared/Icon";

const TABS = [
  { id: "home", label: "Inicio", icon: "home" },
  { id: "marketplace", label: "Market", icon: "store", hideOnIos: true },
  { id: "challenges", label: "Retos", icon: "trophy" },
  { id: "eval", label: "Eval", icon: "bolt" },
  { id: "profile", label: "Perfil", icon: "user" },
];

/**
 * Barra inferior del atleta: íconos SVG (antes emojis), indicador del
 * activo y áreas táctiles de 48 px. Misma navegación que antes.
 */
export default function AthleteBottomNav({ active, onChange, iosApp = false }) {
  return (
    <nav
      className="pf-athlete-bottom-nav"
      aria-label="Navegación atleta"
      style={{
        position: "fixed", left: 0, right: 0, bottom: 0, zIndex: 9999,
        display: "flex", justifyContent: "space-around", alignItems: "stretch",
        background: "#fff", borderTop: "1px solid #e5e7eb",
        boxShadow: "0 -4px 20px rgba(15,23,42,.06)",
        // En pantallas anchas los íconos se agrupan al centro (como el contenido, 760 px).
        padding: "6px max(4px, calc((100vw - 640px) / 2)) calc(8px + env(safe-area-inset-bottom, 0px))",
      }}
    >
      {TABS.filter((t) => !(t.hideOnIos && iosApp)).map((t) => {
        const on = active === t.id;
        return (
          <button
            key={t.id}
            type="button"
            onClick={() => onChange(t.id)}
            aria-current={on ? "page" : undefined}
            style={{
              flex: "1 1 0", maxWidth: 88, minHeight: 48, border: "none", background: "transparent",
              display: "flex", flexDirection: "column", alignItems: "center", justifyContent: "center", gap: 3,
              color: on ? "#c2410c" : "#475569", fontFamily: "inherit", fontWeight: on ? 800 : 600,
              fontSize: 11, cursor: "pointer", position: "relative",
            }}
          >
            <span
              aria-hidden="true"
              style={{ position: "absolute", top: 0, width: 24, height: 3, borderRadius: 999, background: on ? "#ea580c" : "transparent" }}
            />
            <Icon name={t.icon} size={22} strokeWidth={on ? 2.2 : 1.9} />
            <span>{t.label}</span>
          </button>
        );
      })}
    </nav>
  );
}
