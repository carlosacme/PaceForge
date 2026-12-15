import Icon from "./Icon";
import { ICU_SETTINGS_URL, athleteWatchDownCopy, coachWatchDownCopy } from "../../lib/watchHealth";

/**
 * Aviso cuando el reloj dejó de mandar entrenos (health.status === "down").
 * Atleta: pasos para arreglarlo + botón a intervals.icu. Coach: diagnóstico.
 */
export default function WatchHealthBanner({ health, audience = "athlete" }) {
  if (!health || health.status !== "down") return null;
  const athlete = audience === "athlete";
  const copy = athlete ? athleteWatchDownCopy(health) : coachWatchDownCopy(health);
  return (
    <div
      role="status"
      className="pf-watch-down"
      style={{
        padding: "14px 16px",
        borderRadius: 12,
        background: "#fff7ed",
        border: "1px solid #fdba74",
        marginBottom: 12,
        color: "#0f172a",
      }}
    >
      <div style={{ display: "flex", alignItems: "center", gap: 8, fontWeight: 900, fontSize: ".95em", marginBottom: 4 }}>
        <Icon name="alert" size={18} style={{ color: "#ea580c", flexShrink: 0 }} />
        <span>{copy.title}</span>
      </div>
      <div style={{ fontSize: ".82em", color: "#475569", lineHeight: 1.45 }}>{copy.body}</div>
      {athlete ? (
        <>
          <ol style={{ margin: "8px 0 10px", paddingLeft: 20, fontSize: ".82em", color: "#334155", lineHeight: 1.5 }}>
            {copy.steps.map((s) => <li key={s}>{s}</li>)}
          </ol>
          <a
            href={ICU_SETTINGS_URL}
            target="_blank"
            rel="noopener noreferrer"
            style={{
              display: "inline-flex", alignItems: "center", gap: 6, padding: "9px 14px", borderRadius: 10,
              background: "#ea580c", color: "#fff", fontWeight: 800, fontSize: ".85em", textDecoration: "none",
            }}
          >
            Abrir intervals.icu
          </a>
        </>
      ) : null}
    </div>
  );
}
