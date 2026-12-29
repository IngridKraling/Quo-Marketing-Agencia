"use client";

import { useRouter } from "next/navigation";
import { useEffect, useState, useTransition } from "react";
import { cruzarSigmaVentas, usarFcSigma } from "@/app/actions";
import { fecha, pesos } from "@/lib/formato";
import type { Sugerencia } from "@/lib/sigma/ventas";

// Una sola lectura de Sigma por página aunque haya varias filas (se reusa 1 minuto).
let enCurso: { cuando: number; promesa: ReturnType<typeof cruzarSigmaVentas> } | null = null;
const leer = () => {
  if (!enCurso || Date.now() - enCurso.cuando > 60_000) enCurso = { cuando: Date.now(), promesa: cruzarSigmaVentas() };
  return enCurso.promesa;
};

/** Lee Sigma una vez al abrir la página: FC que pueden ser de cada fila de Facturación sin FC. */
export function useSugerenciasSigma(activo = true) {
  const [estado, setEstado] = useState<{ cargando: boolean; sugerencias: Record<string, Sugerencia[]>; error?: string }>({ cargando: activo, sugerencias: {} });
  useEffect(() => {
    if (!activo) return;
    let vivo = true;
    leer()
      .then((r) => vivo && setEstado({ cargando: false, sugerencias: r.sugerencias, error: r.error }))
      .catch((e) => vivo && setEstado({ cargando: false, sugerencias: {}, error: e instanceof Error ? e.message : String(e) }));
    return () => {
      vivo = false;
    };
  }, [activo]);
  return estado;
}

/** «🔎 En Sigma: FA A 0005-00001415 · fecha · monto [Usar esta]» para una fila sin FC. */
export function SugerenciaFc({ filaId, sugerencias, alUsar }: { filaId: string; sugerencias: Record<string, Sugerencia[]>; alUsar?: (fc: string) => void }) {
  const router = useRouter();
  const [pendiente, empezar] = useTransition();
  const [error, setError] = useState("");
  const lista = sugerencias[filaId] ?? [];
  if (!lista.length) return null;
  return (
    <>
      {lista.map((s) => (
        <span key={s.sigmaId} className="mt-1 flex flex-wrap items-center gap-2 rounded-md bg-blue-50 px-2 py-1 text-xs text-blue-900">
          🔎 En Sigma: <b>{s.fc}</b> · {fecha(s.fecha)} · {pesos(s.subtotal)}
          <button
            type="button"
            className="rounded bg-blue-600 px-2 py-0.5 font-semibold text-white hover:bg-blue-700 disabled:opacity-50"
            disabled={pendiente}
            onClick={() =>
              empezar(async () => {
                const r = await usarFcSigma(filaId, s.fc, s.fecha);
                if (r && !r.ok) setError(r.mensaje);
                else {
                  alUsar?.(s.fc);
                  router.refresh();
                }
              })
            }
          >
            {pendiente ? "Guardando…" : "Usar esta"}
          </button>
        </span>
      ))}
      {error && <span className="mt-1 block text-xs text-red-700">{error}</span>}
    </>
  );
}

/** Para las páginas del servidor: lee Sigma y muestra la sugerencia de esa fila. */
export function SugerenciaFcSola({ filaId }: { filaId: string }) {
  const { sugerencias } = useSugerenciasSigma();
  return <SugerenciaFc filaId={filaId} sugerencias={sugerencias} />;
}
