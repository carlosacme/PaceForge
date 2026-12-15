import React from "react";
import Icon from "./Icon";

/**
 * Pantalla vacía guiada: ícono, qué significa y la acción que la resuelve.
 * action = { label, onClick, icon? } (opcional).
 */
export default function EmptyState({ icon = "info", title, text, action, compact = false, style }) {
  return (
    <div
      style={{
        textAlign: "center",
        padding: compact ? "18px 14px" : "32px 18px",
        border: "1px dashed #d6dbe3",
        borderRadius: 16,
        background: "var(--pf-bg-muted)",
        ...style,
      }}
    >
      <div
        style={{
          width: compact ? 40 : 52,
          height: compact ? 40 : 52,
          margin: "0 auto 10px",
          borderRadius: 999,
          background: "var(--pf-primary-soft)",
          color: "var(--pf-primary)",
          display: "flex",
          alignItems: "center",
          justifyContent: "center",
        }}
      >
        <Icon name={icon} size={compact ? 20 : 24} />
      </div>
      {title ? <div style={{ fontWeight: 800, color: "var(--pf-text)", fontSize: compact ? ".92em" : "1em", marginBottom: 4 }}>{title}</div> : null}
      {text ? <div style={{ color: "var(--pf-text-faint)", fontSize: ".84em", lineHeight: 1.45, maxWidth: 360, margin: "0 auto" }}>{text}</div> : null}
      {action ? (
        <button type="button" className="pf-btn-primary" onClick={action.onClick} style={{ marginTop: 14, display: "inline-flex", alignItems: "center", gap: 6 }}>
          {action.icon ? <Icon name={action.icon} size={16} /> : null}
          {action.label}
        </button>
      ) : null}
    </div>
  );
}
