import React from "react";
import { POSES } from "../../lib/exercises/poses";

const SEGMENTS = [
  ["neck", "hip", "body"],
  ["hip", "kB", "far"], ["kB", "fB", "far"],
  ["neck", "eB", "far"], ["eB", "hB", "far"],
  ["hip", "kA", "near"], ["kA", "fA", "near"],
  ["neck", "eA", "near"], ["eA", "hA", "near"],
];

/**
 * Muñeco animado entre dos poses (SVG + SMIL, sin JavaScript por cuadro).
 * Dibujo propio: vista lateral, suelo abajo.
 */
export default function StickFigure({ poses = ["stand", "stand"], size = 120, color = "#0f172a", accent = "#ea580c", duration = 1.8, paused = false, title }) {
  const A = POSES[poses[0]] || POSES.stand;
  const B = POSES[poses[1]] || A;
  const still = A === B || paused;
  const anim = (attr, a, b) => (still ? null : (
    <animate attributeName={attr} values={`${a};${b};${a}`} dur={`${duration}s`} repeatCount="indefinite" calcMode="spline" keySplines="0.45 0 0.55 1;0.45 0 0.55 1" />
  ));
  const stroke = { near: color, far: "#94a3b8", body: color };
  return (
    <svg viewBox="0 -4 100 100" width={size} height={size} role="img" aria-label={title || "Ilustración del ejercicio"} style={{ display: "block" }}>
      <line x1="2" y1="93" x2="98" y2="93" stroke="#cbd5e1" strokeWidth="1.5" strokeLinecap="round" />
      {SEGMENTS.map(([a, b, kind], i) => (
        <line key={i} x1={A[a][0]} y1={A[a][1]} x2={A[b][0]} y2={A[b][1]} stroke={stroke[kind]} strokeWidth={kind === "body" ? 5 : 4} strokeLinecap="round">
          {anim("x1", A[a][0], B[a][0])}
          {anim("y1", A[a][1], B[a][1])}
          {anim("x2", A[b][0], B[b][0])}
          {anim("y2", A[b][1], B[b][1])}
        </line>
      ))}
      <circle cx={A.head[0]} cy={A.head[1]} r="6" fill={accent}>
        {anim("cx", A.head[0], B.head[0])}
        {anim("cy", A.head[1], B.head[1])}
      </circle>
    </svg>
  );
}
