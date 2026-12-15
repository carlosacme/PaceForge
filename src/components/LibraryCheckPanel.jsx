import React, { useEffect, useMemo, useState } from "react";
import Icon from "./shared/Icon";
import { supabase } from "../lib/supabase";
import { checkLibraryWorkout } from "../lib/libraryCheck";

/**
 * "Revisar biblioteca": carga las plantillas propias del coach CON su
 * estructura (la lista normal no la trae), compara totales guardados con lo
 * que suman los pasos y permite corregir km/minutos con un clic.
 * Solo corrige totales; la estructura la cambia el coach al editar.
 */
export default function LibraryCheckPanel({ coachUserId, notify, onClose, onFixed }) {
  const [rows, setRows] = useState(null);
  const [error, setError] = useState("");
  const [busyId, setBusyId] = useState(null);
  const [fixedIds, setFixedIds] = useState(() => new Set());

  useEffect(() => {
    let cancelled = false;
    (async () => {
      const { data, error: err } = await supabase
        .from("workout_library")
        .select("id,title,total_km,duration_min,structure")
        .eq("coach_id", coachUserId)
        .eq("is_system", false)
        .order("title", { ascending: true });
      if (cancelled) return;
      if (err) { setError(err.message); setRows([]); return; }
      setRows(data || []);
    })();
    return () => { cancelled = true; };
  }, [coachUserId]);

  const findings = useMemo(
    () => (rows || [])
      .map((r) => ({ row: r, ...checkLibraryWorkout(r) }))
      .filter((f) => f.issues.length),
    [rows],
  );
  const fixable = findings.filter((f) => f.fix && !fixedIds.has(f.row.id));

  const applyFix = async (f) => {
    setBusyId(f.row.id);
    const { error: err } = await supabase
      .from("workout_library")
      .update(f.fix)
      .eq("id", f.row.id)
      .eq("coach_id", coachUserId);
    setBusyId(null);
    if (err) { notify?.(`No se pudo corregir "${f.row.title}": ${err.message}`); return false; }
    setFixedIds((prev) => new Set(prev).add(f.row.id));
    return true;
  };

  const fixAll = async () => {
    let ok = 0;
    for (const f of fixable) if (await applyFix(f)) ok += 1;
    notify?.(`Totales corregidos en ${ok} plantilla${ok === 1 ? "" : "s"}`);
    onFixed?.();
  };

  const btn = {
    minHeight: 40, padding: "0 12px", borderRadius: 10, border: "1px solid #e2e8f0", background: "#fff",
    fontFamily: "inherit", fontWeight: 700, fontSize: ".78em", color: "#0f172a", cursor: "pointer", whiteSpace: "nowrap",
  };

  return (
    <div
      style={{ position: "fixed", inset: 0, background: "rgba(15,23,42,.45)", zIndex: 10010, display: "flex", alignItems: "center", justifyContent: "center", padding: 12 }}
      onMouseDown={(e) => { if (e.target === e.currentTarget) onClose?.(); }}
    >
      <div role="dialog" aria-modal="true" aria-label="Revisar biblioteca" style={{ width: "min(96vw, 720px)", maxHeight: "88vh", background: "#fff", borderRadius: 16, display: "flex", flexDirection: "column", overflow: "hidden" }}>
        <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between", gap: 10, padding: "14px 18px", borderBottom: "1px solid #e2e8f0" }}>
          <div>
            <div style={{ fontWeight: 800, fontSize: "1em", color: "#0f172a" }}>Revisar biblioteca</div>
            <div style={{ fontSize: ".76em", color: "#475569" }}>Compara los km y minutos guardados con lo que suman los pasos.</div>
          </div>
          <button type="button" onClick={onClose} aria-label="Cerrar" style={{ ...btn, width: 40, padding: 0 }}><Icon name="x" size={16} style={{ margin: "0 auto" }} /></button>
        </div>

        <div style={{ padding: "10px 18px 14px", overflowY: "auto", flex: "1 1 auto" }}>
          {rows == null ? (
            <div style={{ fontSize: ".84em", color: "#64748b", padding: "16px 0" }}>Revisando plantillas…</div>
          ) : error ? (
            <div style={{ fontSize: ".84em", color: "#b91c1c", padding: "16px 0" }}>No se pudo leer la biblioteca: {error}</div>
          ) : findings.length === 0 ? (
            <div style={{ fontSize: ".86em", color: "#047857", fontWeight: 700, padding: "16px 0" }}>
              Revisé {rows.length} plantilla{rows.length === 1 ? "" : "s"}: todo cuadra.
            </div>
          ) : (
            <>
              <div style={{ fontSize: ".8em", color: "#475569", margin: "4px 0 8px" }}>
                {findings.length} de {rows.length} plantillas con algo que revisar.
              </div>
              {findings.map((f) => {
                const done = fixedIds.has(f.row.id);
                return (
                  <div key={f.row.id} style={{ display: "flex", gap: 12, alignItems: "center", padding: "10px 0", borderTop: "1px solid #f1f5f9" }}>
                    <div style={{ flex: "1 1 auto", minWidth: 0 }}>
                      <div style={{ fontWeight: 700, fontSize: ".86em", color: "#0f172a" }}>{f.row.title || "Sin título"}</div>
                      {f.issues.map((i) => (
                        <div key={i.code} style={{ fontSize: ".76em", color: i.code === "strides" ? "#b45309" : "#475569", lineHeight: 1.4 }}>• {i.text}</div>
                      ))}
                    </div>
                    {f.fix ? (
                      <button
                        type="button"
                        disabled={done || busyId === f.row.id}
                        onClick={async () => { if (await applyFix(f)) onFixed?.(); }}
                        style={{ ...btn, color: done ? "#047857" : "#0f172a", cursor: done ? "default" : "pointer" }}
                      >
                        {done ? "✓ Corregido" : busyId === f.row.id ? "Guardando…" : "Corregir totales"}
                      </button>
                    ) : (
                      <span style={{ fontSize: ".72em", color: "#64748b", maxWidth: 140, textAlign: "right" }}>Edita la plantilla para cambiar los pasos</span>
                    )}
                  </div>
                );
              })}
            </>
          )}
        </div>

        {fixable.length > 1 ? (
          <div style={{ display: "flex", justifyContent: "flex-end", padding: "10px 18px 14px", borderTop: "1px solid #e2e8f0" }}>
            <button type="button" onClick={fixAll} disabled={busyId != null} style={{ ...btn, background: "#ea580c", border: "none", color: "#fff", fontWeight: 800 }}>
              Corregir totales en {fixable.length}
            </button>
          </div>
        ) : null}
      </div>
    </div>
  );
}
