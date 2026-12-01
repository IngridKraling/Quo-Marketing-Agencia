"use client";

import { useEffect, useRef, useState } from "react";

type Guardado<T> = { datos: T; base: string | null; guardadoEn: number };

/**
 * Cambios sin guardar de un formulario, guardados en este navegador mientras se escribe: si se sale (por ejemplo,
 * a Conceptos para corregir algo) y se vuelve, se recuperan. `base` identifica lo guardado en el servidor (su
 * fecha de modificación): si coincide, se recupera solo; si el presupuesto se guardó después, se pregunta.
 */
export function useBorradorLocal<T>({
  clave,
  base,
  activo,
  inicial,
  actual,
  aplicar,
}: {
  clave: string;
  base: string | null;
  /** false = no se guarda nada (presupuesto aprobado). */
  activo: boolean;
  inicial: T;
  actual: T;
  aplicar: (datos: T) => void;
}) {
  const [aviso, setAviso] = useState<{ tipo: "recuperado" | "pregunta"; guardadoEn: number; datos: T } | null>(null);
  const listo = useRef(false);

  // Al entrar: ¿hay cambios sin guardar de antes?
  useEffect(() => {
    if (!activo) return;
    let previo: Guardado<T> | null = null;
    try {
      const txt = localStorage.getItem(clave);
      previo = txt ? (JSON.parse(txt) as Guardado<T>) : null;
    } catch {}
    if (previo) {
      if (previo.base === base) {
        aplicar(previo.datos);
        // eslint-disable-next-line react-hooks/set-state-in-effect -- lo guardado en este navegador solo se lee al montar
        setAviso({ tipo: "recuperado", guardadoEn: previo.guardadoEn, datos: previo.datos });
      } else {
        setAviso({ tipo: "pregunta", guardadoEn: previo.guardadoEn, datos: previo.datos });
      }
    }
    listo.current = true;
    // eslint-disable-next-line react-hooks/exhaustive-deps -- solo al entrar
  }, []);

  // Mientras se escribe, se guarda (medio segundo después del último cambio).
  useEffect(() => {
    if (!activo || !listo.current || actual === inicial) return;
    const t = setTimeout(() => {
      try {
        localStorage.setItem(clave, JSON.stringify({ datos: actual, base, guardadoEn: Date.now() } satisfies Guardado<T>));
      } catch {}
    }, 500);
    return () => clearTimeout(t);
  }, [activo, actual, inicial, clave, base]);

  const limpiar = () => {
    try {
      localStorage.removeItem(clave);
    } catch {}
    setAviso(null);
  };

  return {
    aviso,
    /** Vuelve a lo guardado en el servidor y borra los cambios del navegador. */
    descartar: () => {
      limpiar();
      aplicar(inicial);
    },
    /** Usa los cambios del navegador (cuando el presupuesto se guardó después de hacerlos). */
    recuperar: () => {
      if (aviso) aplicar(aviso.datos);
      setAviso((a) => (a ? { ...a, tipo: "recuperado" } : a));
    },
    /** Después de guardar / aprobar: ya no hay cambios pendientes. */
    limpiar,
  };
}
