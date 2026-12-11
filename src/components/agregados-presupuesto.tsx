"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useState, useTransition } from "react";
import { crearAgregado } from "@/app/actions";
import { pesos } from "@/lib/formato";

export type AgregadoResumen = { id: string; codigo: string | null; titulo: string; estado: string; venta: number };

const ESTADO: Record<string, { texto: string; clase: string }> = {
  borrador: { texto: "Borrador", clase: "border-zinc-300 bg-zinc-50 text-zinc-700" },
  enviado: { texto: "Enviado", clase: "border-amber-300 bg-amber-50 text-amber-800" },
  rechazado: { texto: "Rechazado", clase: "border-red-300 bg-red-50 text-red-800" },
  cancelado: { texto: "Cancelado", clase: "border-zinc-300 bg-zinc-100 text-zinc-500" },
};
const APROBADO = { texto: "Aprobado", clase: "border-green-300 bg-green-50 text-green-800" };

/**
 * Columna de la derecha del presupuesto: "El cliente pidió algo más" crea un agregado (presupuesto aparte, mismo
 * cliente) y debajo se listan los que ya tiene.
 */
export function AgregadosPresupuesto({ presupuestoId, puedeAgregar, agregados }: { presupuestoId: string; puedeAgregar: boolean; agregados: AgregadoResumen[] }) {
  const router = useRouter();
  const [pendiente, startTransition] = useTransition();
  const [error, setError] = useState<string | null>(null);
  if (!puedeAgregar && !agregados.length) return null;

  function crear() {
    setError(null);
    startTransition(async () => {
      const r = await crearAgregado(presupuestoId);
      if (r.ok && r.id) router.push(`/presupuestos/${r.id}`);
      else setError(r.mensaje);
    });
  }

  return (
    <div className="space-y-2 border-t border-zinc-100 pt-2 text-sm">
      {agregados.length > 0 && (
        <>
          <p className="text-xs font-semibold uppercase tracking-wide text-zinc-500">Agregados</p>
          <ul className="space-y-1.5">
            {agregados.map((a) => {
              const e = ESTADO[a.estado] ?? APROBADO;
              return (
                <li key={a.id}>
                  <div className="flex items-baseline justify-between gap-2">
                    <Link className="min-w-0 truncate underline" href={`/presupuestos/${a.id}`} title={`${a.codigo ?? ""} · ${a.titulo}`}>{a.titulo}</Link>
                    <span className={`shrink-0 rounded-md border px-1.5 text-[11px] font-medium ${e.clase}`}>{e.texto}</span>
                  </div>
                  <div className="flex justify-between text-xs text-zinc-500">
                    <span className="font-mono">{a.codigo}</span>
                    <span className="tabular-nums">{pesos(a.venta)}</span>
                  </div>
                </li>
              );
            })}
          </ul>
        </>
      )}
      {puedeAgregar && (
        <>
          <button type="button" className="btn w-full" disabled={pendiente} onClick={crear}>
            {pendiente ? "Creando…" : "+ El cliente pidió algo más"}
          </button>
          <p className="text-xs text-zinc-500">Se carga aparte y se le manda al cliente. Cuando lo aprueba, se suma a la factura de este presupuesto.</p>
        </>
      )}
      {error && <p className="text-xs text-red-700">{error}</p>}
    </div>
  );
}

/** Arriba del agregado: de qué presupuesto es. */
export function AvisoAgregado({ original }: { original: { id: string; codigo: string | null; titulo: string } }) {
  return (
    <p className="rounded-md border border-sky-200 bg-sky-50 px-3 py-2 text-sm text-sky-900">
      Esto es un <b>agregado</b> de{" "}
      <Link className="font-semibold underline" href={`/presupuestos/${original.id}`}>{original.titulo}</Link>{" "}
      <span className="font-mono text-xs">({original.codigo})</span>. Cargá solo lo nuevo que pidió el cliente: cuando lo apruebe, se suma a la factura
      del original (si ya estaba facturado, va en una factura aparte).
    </p>
  );
}
