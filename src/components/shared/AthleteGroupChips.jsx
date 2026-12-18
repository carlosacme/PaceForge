import React, { useState } from "react";
import { useAthleteGroups } from "../../lib/useAthleteGroups";

/**
 * Chips de grupos para seleccionar varios atletas de un toque, y guardar la
 * selección actual como grupo nuevo.
 */
export default function AthleteGroupChips({ athletes, selectedIds, onSelect }) {
  const { groups, create, remove } = useAthleteGroups(true);
  const [naming, setNaming] = useState(false);
  const [name, setName] = useState("");
  const valid = new Set((athletes || []).map((a) => String(a.id)));
  const sel = (selectedIds || []).map(String);

  const save = async () => {
    if (!name.trim() || sel.length < 2) return;
    if (await create(name, sel)) {
      setNaming(false);
      setName("");
    }
  };

  if (!groups.length && sel.length < 2) return null;
  return (
    <div className="pf-groups">
      {groups.map((g) => {
        const ids = (g.athlete_ids || []).map(String).filter((id) => valid.has(id));
        const active = ids.length > 0 && ids.length === sel.length && ids.every((id) => sel.includes(id));
        return (
          <span key={g.id} className={`pf-group-chip${active ? " is-active" : ""}`}>
            <button type="button" onClick={() => onSelect(ids)} title="Seleccionar este grupo">👥 {g.name} ({ids.length})</button>
            <button type="button" className="x" aria-label={`Borrar grupo ${g.name}`} onClick={() => remove(g.id)}>×</button>
          </span>
        );
      })}
      {sel.length >= 2 ? (
        naming ? (
          <span className="pf-group-new">
            <input value={name} onChange={(e) => setName(e.target.value)} placeholder="Nombre del grupo" maxLength={60} autoFocus
              onKeyDown={(e) => { if (e.key === "Enter") save(); if (e.key === "Escape") setNaming(false); }} />
            <button type="button" onClick={save} disabled={!name.trim()}>Guardar</button>
          </span>
        ) : (
          <button type="button" className="pf-group-add" onClick={() => setNaming(true)}>+ Guardar selección como grupo</button>
        )
      ) : null}
    </div>
  );
}
