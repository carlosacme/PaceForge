import React from "react";
import { watchSyncStatus, WATCH_STATUS_UI } from "../../lib/watchSync";
import { formatLocalYMD } from "./appShared";

/**
 * "En el reloj" / "Editado · reenviar" / "Por enviar" de un entreno.
 * connected: true | false | null (null = no se sabe: no se pinta nada).
 */
export default function WatchStatusBadge({ workout, connected, size = "md" }) {
  if (connected !== true) return null;
  const status = watchSyncStatus(workout, { connected: true, todayYmd: formatLocalYMD(new Date()) });
  if (!status) return null;
  const ui = WATCH_STATUS_UI[status];
  const small = size === "sm";
  return (
    <span
      title={status === "stale" ? "Se modificó después del último envío: vuelve a enviarlo al reloj." : undefined}
      style={{
        display: "inline-flex",
        alignItems: "center",
        gap: 5,
        fontSize: small ? ".66em" : ".74em",
        fontWeight: 800,
        color: ui.fg,
        background: ui.bg,
        borderRadius: 999,
        padding: small ? "2px 8px" : "4px 10px",
        whiteSpace: "nowrap",
      }}
    >
      <svg width={small ? 11 : 13} height={small ? 11 : 13} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" aria-hidden="true">
        <rect x="7" y="5" width="10" height="14" rx="3" /><path d="M9 5V2h6v3M9 19v3h6v-3" />
      </svg>
      {ui.label}
    </span>
  );
}
