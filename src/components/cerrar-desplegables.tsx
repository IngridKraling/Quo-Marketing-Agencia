"use client";

import { useEffect } from "react";

/**
 * Los menús desplegables (<details data-desplegable>, ej. el «⋯» de las filas) se cierran al hacer clic en
 * cualquier otro lado o con Escape, y al abrir uno se cierran los demás.
 */
export function CerrarDesplegables() {
  useEffect(() => {
    const cerrar = (salvo: EventTarget | null) => {
      document.querySelectorAll<HTMLDetailsElement>("details[data-desplegable][open]").forEach((d) => {
        if (!(salvo instanceof Node && d.contains(salvo))) d.open = false;
      });
    };
    const alClic = (e: MouseEvent) => cerrar(e.target);
    const alTecla = (e: KeyboardEvent) => {
      if (e.key === "Escape") cerrar(null);
    };
    document.addEventListener("click", alClic);
    document.addEventListener("keydown", alTecla);
    return () => {
      document.removeEventListener("click", alClic);
      document.removeEventListener("keydown", alTecla);
    };
  }, []);
  return null;
}
