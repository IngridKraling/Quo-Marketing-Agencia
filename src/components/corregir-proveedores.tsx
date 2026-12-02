"use client";

import { useState } from "react";
import type { LineaInput } from "@/app/actions";
import { proveedoresParaRubro } from "@/lib/opciones";
import type { Catalogo } from "@/lib/servicios/datos";

/**
 * Presupuesto aprobado: corregir el proveedor (y las observaciones) de cada línea sin tocar precios ni venta.
 * Se abre como un recuadro sobre el presupuesto.
 */
export function CorregirProveedores({
  lineas,
  cat,
  pendiente,
  onGuardar,
  onCerrar,
}: {
  lineas: LineaInput[];
  cat: Catalogo;
  pendiente: boolean;
  onGuardar: (cambios: { id: string; proveedor: string | null; observaciones: string | null }[]) => void;
  onCerrar: () => void;
}) {
  const [valores, setValores] = useState(() =>
    Object.fromEntries(lineas.map((l) => [l.id, { proveedor: l.proveedor ?? "", observaciones: l.observaciones ?? "" }])),
  );
  const rubro = (id: string | null) => cat.rubros.find((r) => r.id === id)?.nombre ?? "Sin rubro";
  const cambios = lineas
    .filter((l) => valores[l.id].proveedor.trim() !== (l.proveedor ?? "") || valores[l.id].observaciones.trim() !== (l.observaciones ?? ""))
    .map((l) => ({ id: l.id, proveedor: valores[l.id].proveedor.trim() || null, observaciones: valores[l.id].observaciones.trim() || null }));

  return (
    <div className="fixed inset-0 z-50 flex items-start justify-center overflow-y-auto bg-black/30 p-4" role="dialog" aria-modal="true" aria-label="Corregir proveedores">
      <div className="card my-8 w-full max-w-4xl space-y-3 shadow-xl">
        <div>
          <h2 className="text-lg font-semibold">Corregir proveedores</h2>
          <p className="text-sm text-zinc-500">
            El presupuesto está aprobado: acá solo se cambian el <b>proveedor</b> y las <b>observaciones</b> de cada línea. Los precios, la venta y la
            facturación quedan igual.
          </p>
        </div>
        <div className="max-h-[60vh] overflow-auto">
          <table className="w-full">
            <thead>
              <tr>
                <th className="th">Rubro</th>
                <th className="th">Concepto</th>
                <th className="th">Proveedor</th>
                <th className="th">Observaciones</th>
              </tr>
            </thead>
            <tbody>
              {lineas.map((l) => {
                const { delRubro, sinAsignar } = proveedoresParaRubro(cat.proveedores, l.rubro_id);
                const cambiado = valores[l.id].proveedor.trim() !== (l.proveedor ?? "");
                return (
                  <tr key={l.id} className={cambiado ? "bg-amber-50" : ""}>
                    <td className="td text-xs text-zinc-500">{rubro(l.rubro_id)}</td>
                    <td className="td text-sm font-medium">{l.concepto}</td>
                    <td className="td">
                      <input
                        className="input min-w-44"
                        list={`prov-corregir-${l.id}`}
                        aria-label={`Proveedor de ${l.concepto}`}
                        value={valores[l.id].proveedor}
                        onChange={(e) => setValores((v) => ({ ...v, [l.id]: { ...v[l.id], proveedor: e.target.value } }))}
                      />
                      <datalist id={`prov-corregir-${l.id}`}>
                        {[...delRubro, ...sinAsignar].map((n) => <option key={n} value={n} />)}
                      </datalist>
                    </td>
                    <td className="td">
                      <input
                        className="input min-w-44"
                        aria-label={`Observaciones de ${l.concepto}`}
                        value={valores[l.id].observaciones}
                        onChange={(e) => setValores((v) => ({ ...v, [l.id]: { ...v[l.id], observaciones: e.target.value } }))}
                      />
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
        <div className="flex flex-wrap items-center justify-end gap-2">
          <span className="mr-auto text-sm text-zinc-500">{cambios.length ? `${cambios.length} ${cambios.length === 1 ? "línea cambiada" : "líneas cambiadas"}` : "Sin cambios"}</span>
          <button type="button" className="btn-sec" onClick={onCerrar} disabled={pendiente}>Cancelar</button>
          <button type="button" className="btn" onClick={() => onGuardar(cambios)} disabled={pendiente || !cambios.length}>
            {pendiente ? "Guardando…" : "Guardar correcciones"}
          </button>
        </div>
      </div>
    </div>
  );
}
