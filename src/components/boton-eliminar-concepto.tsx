"use client";

import { useRouter } from "next/navigation";
import { useState, useTransition } from "react";
import { eliminarConcepto } from "@/app/actions";

/** Eliminar un concepto del catálogo, con confirmación. */
export function BotonEliminarConcepto({ id, nombre }: { id: string; nombre: string }) {
  const router = useRouter();
  const [pendiente, startTransition] = useTransition();
  const [errorMsg, setErrorMsg] = useState("");
  return (
    <>
      <button
        type="button"
        className="text-xs text-red-700 underline hover:text-red-900 disabled:opacity-50"
        disabled={pendiente}
        onClick={() => {
          if (
            !window.confirm(
              `¿Eliminar el concepto "${nombre}"?\n\nDeja de aparecer en Conceptos y al cargar presupuestos. Los presupuestos que ya lo usan no cambian. No se puede deshacer.`,
            )
          )
            return;
          startTransition(async () => {
            const r = await eliminarConcepto(id);
            if (r?.ok) router.refresh();
            else setErrorMsg(r?.mensaje ?? "No se pudo eliminar");
          });
        }}
      >
        {pendiente ? "Eliminando…" : "Eliminar"}
      </button>
      {errorMsg && <span className="text-xs text-red-700">{errorMsg}</span>}
    </>
  );
}
