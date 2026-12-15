import React from "react";
import Icon from "./Icon";

/** Ícono + texto alineados en una fila (para botones y títulos). */
export default function IconLabel({ icon, size = 16, gap = 6, children, style }) {
  return (
    <span style={{ display: "inline-flex", alignItems: "center", gap, verticalAlign: "middle", ...style }}>
      <Icon name={icon} size={size} />
      {children}
    </span>
  );
}
