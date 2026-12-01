"use client";

import { useEffect, useState } from "react";

const PREFIJO = "quo-borrador:";
type Datos = {
  titulo?: string;
  cliente_id?: string | null;
  marca?: string | null;
  area_id?: string | null;
  responsable?: string | null;
  fecha_elaboracion?: string | null;
  fecha_evento?: string | null;
};
type Guardado = { datos?: Datos; guardadoEn?: number };
export type BorradorLocal = Datos & { guardadoEn: number };

export const fechaHora = (ms: number) => {
  const tz = { timeZone: "America/Argentina/Buenos_Aires" } as const;
  const d = new Date(ms);
  return `${d.toLocaleDateString("es-AR", { ...tz, day: "2-digit", month: "2-digit" })} a las ${d.toLocaleTimeString("es-AR", { ...tz, hour: "2-digit", minute: "2-digit", hour12: false })}`;
};

/** Presupuestos con cambios sin guardar en este navegador: { id → cuándo }. "nuevo" = uno que todavía no se guardó. */
export function useBorradoresSinGuardar() {
  const [borradores, setBorradores] = useState<Record<string, BorradorLocal>>({});
  useEffect(() => {
    const encontrados: Record<string, BorradorLocal> = {};
    try {
      for (let i = 0; i < localStorage.length; i++) {
        const k = localStorage.key(i);
        if (!k?.startsWith(PREFIJO)) continue;
        const g = JSON.parse(localStorage.getItem(k) ?? "null") as Guardado | null;
        if (g) encontrados[k.slice(PREFIJO.length)] = { ...g.datos, titulo: g.datos?.titulo?.trim() ?? "", guardadoEn: g.guardadoEn ?? 0 };
      }
    } catch {}
    // eslint-disable-next-line react-hooks/set-state-in-effect -- lo guardado en este navegador solo se lee al montar
    setBorradores(encontrados);
  }, []);
  const descartar = (id: string) => {
    try {
      localStorage.removeItem(PREFIJO + id);
    } catch {}
    setBorradores((b) => Object.fromEntries(Object.entries(b).filter(([k]) => k !== id)));
  };
  return { borradores, descartar };
}
