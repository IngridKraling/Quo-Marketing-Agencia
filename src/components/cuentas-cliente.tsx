"use client";

import { useRouter } from "next/navigation";
import { useEffect, useState, useTransition } from "react";
import { cruzarSigmaCompras, cruzarSigmaVentas, marcarFueraAgencia } from "@/app/actions";

/** Al abrir la pantalla: marca cobradas y pagadas en la app lo que ya se dio de baja en Sigma. */
export function CruceSigma() {
  const router = useRouter();
  const [texto, setTexto] = useState<string | null>(null);
  useEffect(() => {
    let vivo = true;
    Promise.all([cruzarSigmaVentas(), cruzarSigmaCompras()])
      .then(([v, c]) => {
        if (!vivo) return;
        const partes = [v.cobradas ? `${v.cobradas} cobranza${v.cobradas === 1 ? "" : "s"}` : "", c.pagadas ? `${c.pagadas} factura${c.pagadas === 1 ? "" : "s"} de compra pagada${c.pagadas === 1 ? "" : "s"}` : ""].filter(Boolean);
        if (partes.length) {
          setTexto(`Se marcaron solas: ${partes.join(" y ")}.`);
          router.refresh();
        }
      })
      .catch(() => {});
    return () => {
      vivo = false;
    };
  }, [router]);
  return texto ? <p className="rounded-md bg-green-50 px-3 py-2 text-sm text-green-800" role="status">{texto}</p> : null;
}

export function OcultarProveedor({ sigmaId, fuera }: { sigmaId: string; fuera: boolean }) {
  const router = useRouter();
  const [pendiente, empezar] = useTransition();
  const [error, setError] = useState<string | null>(null);
  return (
    <span className="inline-flex items-center gap-2">
      {error && <span className="text-xs text-red-700">{error}</span>}
      <button
        type="button"
        disabled={pendiente}
        className="btn-sec whitespace-nowrap px-2.5 py-1 text-xs"
        onClick={() =>
          empezar(async () => {
            const r = await marcarFueraAgencia(sigmaId, fuera);
            if (r?.ok) router.refresh();
            else setError(r?.mensaje ?? "No se pudo");
          })
        }
      >
        {fuera ? "No es de la agencia" : "Volver a mostrar"}
      </button>
    </span>
  );
}
