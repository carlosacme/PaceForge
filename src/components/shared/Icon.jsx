import React from "react";
import { ICON_PATHS as PATHS } from "../../lib/iconPaths";

/**
 * Íconos SVG de trazo (24x24, currentColor). Reemplazan los emojis de la
 * navegación y los botones: se ven iguales en Android, iPhone y escritorio
 * y toman el color del texto.
 *
 * Uso: <Icon name="calendar" size={20} />. Nombre desconocido -> no pinta.
 */

export default function Icon({ name, size = 20, strokeWidth = 2, style, title }) {
  const d = PATHS[name];
  if (!d) return null;
  return (
    <svg
      width={size}
      height={size}
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth={strokeWidth}
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden={title ? undefined : "true"}
      role={title ? "img" : undefined}
      aria-label={title}
      style={{ flexShrink: 0, display: "block", ...style }}
    >
      <path d={d} />
    </svg>
  );
}
