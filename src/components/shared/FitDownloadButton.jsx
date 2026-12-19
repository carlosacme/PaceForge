import React, { useState } from "react";
import { isRunWorkout, getWorkoutDetailGroups } from "../../lib/intervals";
import { stripTestTimeGoalsFromStructure } from "../../lib/enrichPace";

/**
 * Descarga el entreno como archivo .fit (los mismos pasos y ritmos que van al
 * reloj por intervals.icu). Sirve cuando intervals.icu no sincroniza o para
 * cargarlo a mano en Garmin Connect / el reloj.
 */
export default function FitDownloadButton({ workout, vdot = 42.5 }) {
  const [state, setState] = useState({ busy: false, msg: "" });
  if (!workout || !isRunWorkout(workout)) return null;

  const download = async () => {
    setState({ busy: true, msg: "" });
    try {
      const { encodeFitWorkout, fitFileName } = await import("../../lib/fitWorkoutEncode");
      const { shareBlobOrDownload } = await import("../../lib/shareCard");
      const structure = stripTestTimeGoalsFromStructure(workout.title, workout.structure ?? workout.workout_structure);
      const { groups } = getWorkoutDetailGroups({ ...workout, structure }, vdot);
      const bytes = encodeFitWorkout({ name: workout.title || "Entreno", groups });
      const blob = new Blob([bytes], { type: "application/octet-stream" });
      const how = await shareBlobOrDownload(blob, fitFileName(workout), workout.title || "Entreno");
      setState({ busy: false, msg: how === "error" ? "No se pudo descargar el archivo." : how === "cancelled" ? "" : "Listo. Cárgalo en tu reloj como se explica abajo." });
    } catch (e) {
      setState({ busy: false, msg: e?.message || "No se pudo crear el archivo." });
    }
  };

  return (
    <details className="pf-fit-dl">
      <summary>⌚ Descargar para mi reloj (.fit)</summary>
      <div className="body">
        <p>El mismo entreno, con sus pasos y ritmos, para cargarlo a mano si intervals.icu no lo envía.</p>
        <button type="button" className="pf-btn" onClick={download} disabled={state.busy}>
          {state.busy ? "Creando archivo…" : "Descargar archivo .fit"}
        </button>
        {state.msg ? <div className="msg">{state.msg}</div> : null}
        <ul>
          <li><b>Garmin:</b> en Garmin Connect (web) › Entrenamiento › Entrenamientos › Importar, y luego «Enviar al dispositivo». O por cable, cópialo a la carpeta <code>GARMIN/NewFiles</code> del reloj.</li>
          <li><b>Otras marcas:</b> impórtalo en su app o web si acepta entrenamientos .fit.</li>
        </ul>
      </div>
    </details>
  );
}
