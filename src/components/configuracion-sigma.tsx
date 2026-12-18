"use client";

import { useState, useTransition } from "react";
import { guardarCuentaSigma, probarSigma } from "@/app/actions";
import { FormAccion } from "@/components/form-accion";
import { coincide } from "@/lib/catalogo";

/** Botón para probar la conexión con Sigma (pide la lista de clientes). */
export function ProbarSigma() {
  const [pendiente, startTransition] = useTransition();
  const [r, setR] = useState<{ ok: boolean; mensaje: string } | null>(null);
  return (
    <div className="flex flex-wrap items-center gap-3">
      <button type="button" className="btn-sec" disabled={pendiente} onClick={() => startTransition(async () => setR(await probarSigma()))}>
        {pendiente ? "Probando…" : "Probar conexión"}
      </button>
      {r && <span className={`text-sm ${r.ok ? "text-green-700" : "text-red-700"}`}>{r.ok ? "✓ " : ""}{r.mensaje}</span>}
    </div>
  );
}

type Cuenta = { id: string; cuenta: string; subcuenta: number; nombre: string; area_id: string | null; activo: boolean };

/** Cuentas de Sigma del desplegable de Compras: buscar, editar, desactivar y agregar. */
export function CuentasSigma({ cuentas, areas }: { cuentas: Cuenta[]; areas: { id: string; nombre: string }[] }) {
  const [q, setQ] = useState("");
  const grupos = [...new Set(cuentas.map((c) => c.cuenta))];
  const visibles = cuentas.filter((c) => !q || coincide(q, c.cuenta, String(c.subcuenta), c.nombre));
  const areaSelect = (valor: string | null) => (
    <select name="area_id" defaultValue={valor ?? ""} className="input w-44" aria-label="Área">
      <option value="">Sin área</option>
      {areas.map((a) => <option key={a.id} value={a.id}>{a.nombre}</option>)}
    </select>
  );
  return (
    <div className="space-y-3">
      <input className="input max-w-xs" placeholder="Buscar cuenta…" value={q} onChange={(e) => setQ(e.target.value)} aria-label="Buscar cuenta" />
      <div className="max-h-[32rem] space-y-1 overflow-y-auto pr-1">
        {grupos.map((g) => {
          const del = visibles.filter((c) => c.cuenta === g);
          if (!del.length) return null;
          return (
            <div key={g}>
              <p className="sticky top-0 z-10 bg-white py-1 text-xs font-semibold uppercase tracking-wide text-zinc-500">{g}</p>
              {del.map((c) => (
                <FormAccion key={c.id} action={guardarCuentaSigma} boton="Guardar" variante="sec" className={`flex flex-wrap items-center gap-2 py-1 ${c.activo ? "" : "opacity-60"}`}>
                  <input type="hidden" name="id" value={c.id} />
                  <input type="hidden" name="cuenta" value={c.cuenta} />
                  <input name="subcuenta" type="number" min={0} defaultValue={c.subcuenta} className="input w-16" aria-label="N°" />
                  <input name="nombre" defaultValue={c.nombre} className="input w-64" aria-label="Nombre" />
                  {areaSelect(c.area_id)}
                  <label className="flex items-center gap-1 text-xs"><input type="checkbox" name="activo" defaultChecked={c.activo} /> Activa</label>
                </FormAccion>
              ))}
            </div>
          );
        })}
        {!visibles.length && <p className="text-sm text-zinc-500">Ninguna cuenta coincide con la búsqueda.</p>}
      </div>
      <FormAccion action={guardarCuentaSigma} boton="+ Agregar" className="flex flex-wrap items-center gap-2 border-t border-zinc-200 pt-3">
        <input name="cuenta" list="cuentas-sigma-grupos" placeholder="Cuenta (ej. CMV AGENCIA)" required className="input w-60" />
        <datalist id="cuentas-sigma-grupos">{grupos.map((g) => <option key={g} value={g} />)}</datalist>
        <input name="subcuenta" type="number" min={0} placeholder="N°" required className="input w-16" />
        <input name="nombre" placeholder="Nombre (ej. ALQUILER OFICINA)" required className="input w-64" />
        {areaSelect(null)}
      </FormAccion>
      <p className="text-xs text-zinc-500">
        Podés agregar cualquier cuenta del plan de cuentas, no solo las CMV. Con el área <b>Agencia</b> y sin presupuesto, una compra es <b>gasto general</b> (alquiler, luz, contador…).
        Una cuenta que ya se usó no se borra: se desactiva y deja de aparecer en el desplegable.
      </p>
    </div>
  );
}
