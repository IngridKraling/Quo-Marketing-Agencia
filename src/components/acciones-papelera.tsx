"use client";

import { useRouter } from "next/navigation";
import { useState, useTransition } from "react";
import { eliminarDefinitivamente, restaurarPresupuesto } from "@/app/actions";

/** Restaurar o borrar para siempre un presupuesto de la Papelera. */
/** alBorrar: a dónde ir después de borrar definitivamente (si no, se recarga la página). */
export function AccionesPapelera({ id, nombre, alBorrar }: { id: string; nombre: string; alBorrar?: string }) {
  const router = useRouter();
  const [pendiente, startTransition] = useTransition();
  const [aviso, setAviso] = useState<{ ok: boolean; texto: string } | null>(null);

  function ejecutar(accion: () => Promise<{ ok: boolean; mensaje: string } | null>, despues?: () => void) {
    startTransition(async () => {
      const r = await accion();
      setAviso(r ? { ok: r.ok, texto: r.mensaje } : null);
      if (r?.ok) (despues ?? router.refresh)();
    });
  }

  return (
    <span className="inline-flex flex-wrap items-center gap-3">
      <button
        type="button"
        className="btn-sec"
        disabled={pendiente}
        onClick={() => ejecutar(() => restaurarPresupuesto(id))}
      >
        Restaurar
      </button>
      <button
        type="button"
        className="text-sm text-red-700 underline hover:text-red-900 disabled:opacity-50"
        disabled={pendiente}
        onClick={() =>
          window.confirm(`¿Borrar definitivamente ${nombre}?\n\nSe borran sus líneas, versiones y filas de facturación. No se puede deshacer.`) &&
          ejecutar(() => eliminarDefinitivamente(id), alBorrar ? () => router.push(alBorrar) : undefined)
        }
      >
        Borrar definitivamente
      </button>
      {aviso && !aviso.ok && <span className="text-sm text-red-700">{aviso.texto}</span>}
    </span>
  );
}
