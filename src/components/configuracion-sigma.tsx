"use client";

import { SelectorBuscable } from "@/components/selector-buscable";
import { useState, useTransition } from "react";
import { guardarCuentaSigma, probarSigma, traerCuentasSigma, traerProveedoresSigma, type Resultado } from "@/app/actions";
import { FormAccion } from "@/components/form-accion";
import { coincide } from "@/lib/catalogo";

const ACCIONES = { probar: probarSigma, cuentas: traerCuentasSigma, proveedores: traerProveedoresSigma } as const;

/** Botón que le pide algo a Sigma y muestra cómo salió. */
export function BotonSigma({ accion, texto, cargando }: { accion: keyof typeof ACCIONES; texto: string; cargando: string }) {
  const [pendiente, startTransition] = useTransition();
  const [r, setR] = useState<Resultado>(null);
  return (
    <div className="flex flex-wrap items-center gap-3">
      <button type="button" className="btn-sec" disabled={pendiente} onClick={() => startTransition(async () => setR(await ACCIONES[accion]()))}>
        {pendiente ? cargando : texto}
      </button>
      {r && <span className={`text-sm ${r.ok ? "text-green-700" : "text-red-700"}`}>{r.ok ? "✓ " : ""}{r.mensaje}</span>}
    </div>
  );
}

/** Botón para probar la conexión con Sigma (pide la lista de clientes). */
export const ProbarSigma = () => <BotonSigma accion="probar" texto="Probar conexión" cargando="Probando…" />;

type Cuenta = { id: string; codigo: number; cuenta: string; subcuenta: number | null; nombre: string; area_id: string | null; activo: boolean };

/** Cuentas de Sigma del desplegable de Compras: buscar, editar, desactivar y agregar. */
export function CuentasSigma({ cuentas, areas }: { cuentas: Cuenta[]; areas: { id: string; nombre: string }[] }) {
  const [q, setQ] = useState("");
  const grupos = [...new Map(cuentas.map((c) => [c.codigo, c.cuenta]))];
  const visibles = cuentas.filter((c) => !q || coincide(q, `${c.codigo}`, c.cuenta, `${c.codigo}-${c.subcuenta ?? ""}`, c.nombre));
  const areaSelect = (valor: string | null) => (
    <div className="w-44">
      <SelectorBuscable name="area_id" etiqueta="Área" defaultValor={valor ?? ""} opciones={[{ valor: "", texto: "Sin área" }, ...areas.map((a) => ({ valor: a.id, texto: a.nombre }))]} />
    </div>
  );
  return (
    <div className="space-y-3">
      <input className="input max-w-xs" placeholder="Buscar cuenta…" value={q} onChange={(e) => setQ(e.target.value)} aria-label="Buscar cuenta" />
      <div className="max-h-[32rem] space-y-1 overflow-y-auto pr-1">
        {grupos.map(([codigo, nombre]) => {
          const del = visibles.filter((c) => c.codigo === codigo);
          if (!del.length) return null;
          return (
            <div key={codigo}>
              <p className="sticky top-0 z-10 bg-white py-1 text-xs font-semibold uppercase tracking-wide text-zinc-500">{codigo} · {nombre}</p>
              {del.map((c) => (
                <FormAccion key={c.id} action={guardarCuentaSigma} boton="Guardar" variante="sec" className={`flex flex-wrap items-center gap-2 py-1 ${c.activo ? "" : "opacity-60"}`}>
                  <input type="hidden" name="id" value={c.id} />
                  <input type="hidden" name="codigo" value={c.codigo} />
                  <input type="hidden" name="cuenta" value={c.cuenta} />
                  <span className="w-14 text-right font-mono text-xs text-zinc-500">{c.codigo}-</span>
                  <input name="subcuenta" type="number" min={0} defaultValue={c.subcuenta ?? ""} className="input w-16" aria-label="Subcuenta" />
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
        <input name="codigo" type="number" min={1} placeholder="N° (70002)" required className="input w-28" />
        <input name="cuenta" list="cuentas-sigma-grupos" placeholder="Cuenta (ej. CMV AGENCIA)" required className="input w-60" />
        <datalist id="cuentas-sigma-grupos">{grupos.map(([codigo, nombre]) => <option key={codigo} value={nombre} />)}</datalist>
        <input name="subcuenta" type="number" min={0} placeholder="Sub." className="input w-16" />
        <input name="nombre" placeholder="Nombre (ej. ALQUILER OFICINA)" required className="input w-64" />
        {areaSelect(null)}
      </FormAccion>
      <p className="text-xs text-zinc-500">
        Lo más fácil es <b>Traer cuentas de Sigma</b>. También podés agregar cualquier cuenta del plan de cuentas a mano (con el mismo número que en Sigma). Con el área <b>Agencia</b> y sin presupuesto, una compra es <b>gasto general</b> (alquiler, luz, contador…).
        Una cuenta que ya se usó no se borra: se desactiva y deja de aparecer en el desplegable.
      </p>
    </div>
  );
}
