import React, { useState } from "react";
import Icon from "./Icon";
import { DEFAULT_QUICK_REPLIES, fillQuickReply, loadCustomQuickReplies, saveCustomQuickReplies } from "../../lib/quickReplies";

const chip = {
  flexShrink: 0,
  border: "1px solid #e2e8f0",
  background: "#fff",
  color: "#334155",
  borderRadius: 999,
  padding: "6px 12px",
  fontSize: ".76em",
  fontWeight: 700,
  fontFamily: "inherit",
  cursor: "pointer",
  whiteSpace: "nowrap",
  display: "inline-flex",
  alignItems: "center",
  gap: 6,
};

/**
 * Fila deslizable de respuestas rápidas. Tocar una la pone en el cuadro de
 * texto (no la envía) para que el coach pueda ajustarla. «Guardar» agrega el
 * borrador actual a sus respuestas propias.
 */
export default function QuickReplies({ athleteName, draft, onPick }) {
  const [custom, setCustom] = useState(() => loadCustomQuickReplies());
  const [editing, setEditing] = useState(false);
  const canSave = draft && draft.trim().length >= 3 && !custom.includes(draft.trim());

  return (
    <div style={{ display: "flex", gap: 6, overflowX: "auto", padding: "2px 0 8px", WebkitOverflowScrolling: "touch" }} aria-label="Respuestas rápidas">
      {custom.map((t) => (
        <button
          key={`c-${t}`}
          type="button"
          style={{ ...chip, borderColor: "#fed7aa", background: "#fff7ed", color: "#9a3412" }}
          onClick={() => (editing ? setCustom(saveCustomQuickReplies(custom.filter((x) => x !== t))) : onPick(fillQuickReply(t, athleteName)))}
          aria-label={editing ? `Quitar «${t}»` : undefined}
        >
          {t.length > 38 ? `${t.slice(0, 36)}…` : t}
          {editing ? <Icon name="x" size={13} /> : null}
        </button>
      ))}
      {!editing &&
        DEFAULT_QUICK_REPLIES.map((t) => (
          <button key={t} type="button" style={chip} onClick={() => onPick(fillQuickReply(t, athleteName))}>
            {fillQuickReply(t, athleteName)}
          </button>
        ))}
      {canSave && !editing ? (
        <button type="button" style={{ ...chip, borderStyle: "dashed" }} onClick={() => setCustom(saveCustomQuickReplies([draft.trim(), ...custom]))}>
          <Icon name="plus" size={13} /> Guardar como respuesta
        </button>
      ) : null}
      {custom.length ? (
        <button type="button" style={{ ...chip, color: "#64748b" }} onClick={() => setEditing((v) => !v)}>
          {editing ? "Listo" : <><Icon name="edit" size={13} /> Editar</>}
        </button>
      ) : null}
    </div>
  );
}
