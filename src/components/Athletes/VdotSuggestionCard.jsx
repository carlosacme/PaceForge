import Icon from "../shared/Icon";
import { vdotSuggestionCopy } from "../../lib/vdotSuggestion";

const fmtDate = (ymd) => {
  const [, m, d] = String(ymd).split("-").map(Number);
  return `${d}/${m}`;
};

export default function VdotSuggestionCard({ suggestion, onApply, onDismiss, applying }) {
  const copy = vdotSuggestionCopy(suggestion);
  if (!copy) return null;
  const up = suggestion.direction === "up";
  const accent = up ? "#16a34a" : "#d97706";
  return (
    <div
      className="pf-vdot-suggest"
      style={{
        padding: "14px 16px", borderRadius: 12, marginBottom: 12,
        background: up ? "#f0fdf4" : "#fffbeb", border: `1px solid ${up ? "#86efac" : "#fcd34d"}`, color: "#0f172a",
      }}
    >
      <div style={{ display: "flex", alignItems: "center", gap: 8, fontWeight: 900, fontSize: ".95em", marginBottom: 4 }}>
        <Icon name="sparkle" size={18} style={{ color: accent, flexShrink: 0 }} />
        <span>{copy.title}</span>
      </div>
      <div style={{ fontSize: ".82em", color: "#475569", lineHeight: 1.45 }}>{copy.body}</div>
      <div style={{ display: "flex", flexWrap: "wrap", gap: 6, margin: "8px 0 10px" }}>
        {suggestion.samples.map((s) => (
          <span key={`${s.date}-${s.title}`} title={s.title} style={{ fontSize: ".74em", padding: "3px 8px", borderRadius: 999, background: "#fff", border: "1px solid #e2e8f0", color: "#334155" }}>
            {fmtDate(s.date)} · {String(s.vdot).replace(".", ",")}
          </span>
        ))}
      </div>
      <div style={{ display: "flex", gap: 8, flexWrap: "wrap" }}>
        <button
          type="button"
          onClick={onApply}
          disabled={applying}
          style={{ padding: "9px 14px", borderRadius: 10, border: "none", background: accent, color: "#fff", fontWeight: 800, fontSize: ".85em", cursor: "pointer", fontFamily: "inherit", opacity: applying ? 0.6 : 1 }}
        >
          {applying ? "Guardando…" : copy.cta}
        </button>
        <button
          type="button"
          onClick={onDismiss}
          disabled={applying}
          style={{ padding: "9px 14px", borderRadius: 10, border: "1px solid #cbd5e1", background: "#fff", color: "#334155", fontWeight: 700, fontSize: ".85em", cursor: "pointer", fontFamily: "inherit" }}
        >
          Ahora no
        </button>
      </div>
    </div>
  );
}
