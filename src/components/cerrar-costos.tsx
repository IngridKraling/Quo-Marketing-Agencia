"use client";

import { useState, useTransition } from "react";
import { cambiarCostosCerrados, type Resultado } from "@/app/actions";

/** Botón «Cerrar costos» / «Reabrir costos» (con confirmación) de la página de costos reales. */
export function CerrarCostos({ id, codigo, cerrado }: { id: string; codigo: string; cerrado: boolean }) {
  const [preguntando, setPreguntando] = useState(false);
  const [r, setR] = useState<Resultado>(null);
  const [pendiente, empezar] = useTransition();
  const cambiar = (cerrar: boolean) =>
    empezar(async () => {
      const res = await cambiarCostosCerrados(id, cerrar);
      setR(res?.ok ? null : res);
      if (res?.ok) setPreguntando(false);
    });
  if (!cerrado)
    return (
      <span className="flex items-center gap-2">
        {r && <span className="text-sm text-red-700">{r.mensaje}</span>}
        <button type="button" className="btn" disabled={pendiente} onClick={() => cambiar(true)}>
          {pendiente ? "Cerrando…" : "🔒 Cerrar costos"}
        </button>
      </span>
    );
  return (
    <span className="relative">
      <button type="button" className="btn-sec" onClick={() => setPreguntando(true)}>
        Reabrir costos
      </button>
      {preguntando && (
        <div className="absolute right-0 z-20 mt-2 w-80 space-y-2 rounded-lg border border-zinc-200 bg-white p-4 shadow-md">
          <p className="font-medium">¿Reabrir los costos de {codigo}?</p>
          <p className="text-sm text-zinc-600">Va a volver a aparecer en las listas para imputar en Compras y Personal.</p>
          <div className="flex gap-2">
            <button type="button" className="btn" disabled={pendiente} onClick={() => cambiar(false)}>
              {pendiente ? "Reabriendo…" : "Sí, reabrir"}
            </button>
            <button type="button" className="btn-sec" onClick={() => setPreguntando(false)}>
              Cancelar
            </button>
          </div>
          {r && <p className="text-sm text-red-700">{r.mensaje}</p>}
        </div>
      )}
    </span>
  );
}
