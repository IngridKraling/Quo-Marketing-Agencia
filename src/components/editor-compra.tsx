"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useState, useTransition } from "react";
import { eliminarFacturaCompra, guardarFacturaCompra, lineasParaCompra } from "@/app/actions";
import { CampoPesos } from "@/components/campo-pesos";
import { repartirCuotas, sumarMeses, textoCuenta, totalesCompra, type CuentaSigma, type CuotaCompra, type ItemCompra } from "@/lib/compras";
import { pesos, PRIMER_DIA } from "@/lib/formato";

export type PresupuestoCompra = { id: string; codigo: string | null; titulo: string; area_id: string | null };
export type LineaCompra = { id: string; concepto: string; costo: number };
export type FacturaCompraDatos = {
  id?: string;
  proveedor_nombre: string;
  tipo: string;
  numero: string;
  fecha: string;
  percepciones: number;
  observaciones: string | null;
  items: ItemCompra[];
  cuotas: CuotaCompra[];
};

const TIPOS = ["A", "B", "C", "M", "E", "X"];
const IVAS = [21, 10.5, 27, 0];
const itemVacio = (): ItemCompra => ({ cuenta_id: null, descripcion: "", neto: 0, iva_pct: 21, presupuesto_id: null, linea_id: null });
const r2 = (n: number) => Math.round(n * 100) / 100;

/** Rótulo de la columna en el celular (en pantallas grandes está en el encabezado de la tabla). */
const Rotulo = ({ children }: { children: string }) => <span className="mb-0.5 block text-xs text-zinc-500 lg:sr-only">{children}</span>;

/**
 * Carga y edición de una factura de compra: cada ítem con su cuenta de Sigma y a qué presupuesto (y línea) pertenece.
 * Las cuentas de Agencia son gastos generales: no van a ningún presupuesto. El total se paga en una o más cuotas.
 */
export function EditorCompra({
  inicial,
  cuentas,
  areas,
  presupuestos,
  proveedores,
  lineasIniciales,
}: {
  inicial: FacturaCompraDatos;
  cuentas: CuentaSigma[];
  areas: { id: string; nombre: string; prefijo: string }[];
  presupuestos: PresupuestoCompra[];
  proveedores: string[];
  lineasIniciales: Record<string, LineaCompra[]>;
}) {
  const router = useRouter();
  const [f, setF] = useState(inicial);
  const [lineas, setLineas] = useState(lineasIniciales);
  const [mensaje, setMensaje] = useState<{ ok: boolean; texto: string } | null>(null);
  const [pendiente, startTransition] = useTransition();

  const areaAgencia = areas.find((a) => a.prefijo === "AG")?.id ?? null;
  const cuentaPorId = new Map(cuentas.map((c) => [c.id, c]));
  const grupos = [...new Set(cuentas.map((c) => c.cuenta))];
  const tot = totalesCompra(f.items, f.percepciones);

  /** Cambia algo que mueve el total: las cuotas se vuelven a repartir (conservando vencimientos y pagos). */
  function conTotal(sig: FacturaCompraDatos, cant = sig.cuotas.length): FacturaCompraDatos {
    const total = totalesCompra(sig.items, sig.percepciones).total;
    const primero = sig.cuotas[0]?.vencimiento ?? null;
    const nuevas = repartirCuotas(total, cant, primero).map((c, i) => {
      const vieja = sig.cuotas[i];
      return vieja ? { ...c, vencimiento: vieja.vencimiento ?? c.vencimiento, pagada: vieja.pagada, fecha_pago: vieja.fecha_pago } : c;
    });
    return { ...sig, cuotas: nuevas };
  }

  const cambiar = (cambios: Partial<FacturaCompraDatos>) => setF((x) => ({ ...x, ...cambios }));
  const cambiarItem = (i: number, cambios: Partial<ItemCompra>, recalcular = false) =>
    setF((x) => {
      const sig = { ...x, items: x.items.map((it, j) => (j === i ? { ...it, ...cambios } : it)) };
      return recalcular ? conTotal(sig) : sig;
    });
  const cambiarCuota = (i: number, cambios: Partial<CuotaCompra>) =>
    setF((x) => {
      const cuotas = x.cuotas.map((c, j) => (j === i ? { ...c, ...cambios } : c));
      // Al poner el primer vencimiento, las cuotas siguientes sin fecha vencen un mes después cada una.
      if (i === 0 && cambios.vencimiento) cuotas.forEach((c, j) => j > 0 && !c.vencimiento && (c.vencimiento = sumarMeses(cambios.vencimiento!, j)));
      return { ...x, cuotas };
    });

  async function cargarLineas(presupuestoId: string) {
    if (lineas[presupuestoId]) return;
    const ls = await lineasParaCompra(presupuestoId);
    setLineas((x) => ({ ...x, [presupuestoId]: ls }));
  }

  function elegirCuenta(i: number, cuentaId: string | null) {
    const c = cuentaId ? cuentaPorId.get(cuentaId) : null;
    const it = f.items[i];
    const p = presupuestos.find((x) => x.id === it.presupuesto_id);
    // Cuenta de Agencia: gasto general. Cuenta de otra área: el presupuesto elegido tiene que ser de esa área.
    const sacar = !!c && (c.area_id === areaAgencia || (!!p && !!c.area_id && p.area_id !== c.area_id));
    cambiarItem(i, { cuenta_id: cuentaId, ...(sacar ? { presupuesto_id: null, linea_id: null } : {}) });
  }

  function elegirPresupuesto(i: number, presupuestoId: string | null) {
    cambiarItem(i, { presupuesto_id: presupuestoId, linea_id: null });
    if (presupuestoId) void cargarLineas(presupuestoId);
  }

  function guardar() {
    setMensaje(null);
    startTransition(async () => {
      const r = await guardarFacturaCompra({ ...f, observaciones: f.observaciones ?? "" });
      setMensaje({ ok: r.ok, texto: r.mensaje });
      if (r.ok && !f.id && r.id) router.replace(`/compras/${r.id}`);
      else if (r.ok) router.refresh();
    });
  }

  function eliminar() {
    if (!f.id || !confirm("¿Eliminar esta factura de compra?")) return;
    startTransition(async () => {
      const r = await eliminarFacturaCompra(f.id!);
      if (r?.ok) router.push("/compras");
      else setMensaje({ ok: false, texto: r?.mensaje ?? "No se pudo eliminar" });
    });
  }

  const cols = "lg:grid-cols-[minmax(0,1.5fr)_minmax(0,1.2fr)_8.5rem_5.5rem_minmax(0,1.4fr)_minmax(0,1.4fr)_2rem]";

  return (
    <div className="space-y-4">
      <section className="card space-y-4">
        <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-[minmax(0,2fr)_6rem_minmax(0,1.2fr)_10rem]">
          <label className="text-sm">
            Proveedor
            <input
              className="input mt-1"
              list="proveedores-compra"
              value={f.proveedor_nombre}
              onChange={(e) => cambiar({ proveedor_nombre: e.target.value })}
              placeholder="Elegí o escribí el proveedor"
            />
            <datalist id="proveedores-compra">
              {proveedores.map((p) => <option key={p} value={p} />)}
            </datalist>
          </label>
          <label className="text-sm">
            Tipo
            <select className="input mt-1" value={f.tipo} onChange={(e) => cambiar({ tipo: e.target.value })}>
              {TIPOS.map((t) => <option key={t}>{t}</option>)}
            </select>
          </label>
          <label className="text-sm">
            Número
            <input className="input mt-1" value={f.numero} onChange={(e) => cambiar({ numero: e.target.value })} placeholder="0003-00012458" />
          </label>
          <label className="text-sm">
            Fecha
            <input type="date" min={PRIMER_DIA} className="input mt-1" value={f.fecha} onChange={(e) => cambiar({ fecha: e.target.value })} />
          </label>
        </div>

        <div>
          <h2 className="mb-2 text-sm font-semibold">Ítems · a qué presupuesto pertenece cada uno</h2>
          <div className={`hidden gap-2 border-b border-zinc-200 bg-zinc-50 px-2 py-2 text-xs font-medium uppercase tracking-wide text-zinc-500 lg:grid ${cols}`}>
            <span>Cuenta Sigma</span>
            <span>Ítem</span>
            <span className="text-right">Neto</span>
            <span>IVA</span>
            <span>Pertenece a</span>
            <span>Línea del presupuesto</span>
            <span />
          </div>
          {f.items.map((it, i) => {
            const cuenta = it.cuenta_id ? cuentaPorId.get(it.cuenta_id) : undefined;
            const esAgencia = !!cuenta && cuenta.area_id === areaAgencia;
            const opciones = presupuestos.filter((p) => !cuenta?.area_id || p.area_id === cuenta.area_id || p.id === it.presupuesto_id);
            const ls = it.presupuesto_id ? lineas[it.presupuesto_id] : undefined;
            return (
              <div key={i} className={`grid items-end gap-2 border-b border-zinc-100 px-2 py-2 sm:grid-cols-2 ${cols} lg:items-center`}>
                <label className="block min-w-0">
                  <Rotulo>Cuenta Sigma</Rotulo>
                  <select className="input" value={it.cuenta_id ?? ""} onChange={(e) => elegirCuenta(i, e.target.value || null)}>
                    <option value="">— Elegí la cuenta —</option>
                    {grupos.map((g) => (
                      <optgroup key={g} label={g}>
                        {cuentas.filter((c) => c.cuenta === g && (c.activo !== false || c.id === it.cuenta_id)).map((c) => (
                          <option key={c.id} value={c.id}>{textoCuenta(c)}</option>
                        ))}
                      </optgroup>
                    ))}
                  </select>
                </label>
                <label className="block min-w-0">
                  <Rotulo>Ítem</Rotulo>
                  <input className="input" value={it.descripcion} onChange={(e) => cambiarItem(i, { descripcion: e.target.value })} placeholder="Qué se compró" />
                </label>
                <div className="min-w-0">
                  <Rotulo>Neto</Rotulo>
                  <CampoPesos etiqueta="Neto" className="input text-right tabular-nums" valor={it.neto || null} onCambio={(v) => cambiarItem(i, { neto: v ?? 0 }, true)} />
                </div>
                <label className="block min-w-0">
                  <Rotulo>IVA</Rotulo>
                  <select className="input" value={it.iva_pct} onChange={(e) => cambiarItem(i, { iva_pct: Number(e.target.value) }, true)}>
                    {IVAS.map((v) => <option key={v} value={v}>{String(v).replace(".", ",")} %</option>)}
                  </select>
                </label>
                <label className="block min-w-0">
                  <Rotulo>Pertenece a</Rotulo>
                  {esAgencia ? (
                    <span className="input block bg-zinc-100 text-zinc-600">🏢 Agencia</span>
                  ) : (
                    <select className={`input ${!it.presupuesto_id ? "border-amber-400" : ""}`} value={it.presupuesto_id ?? ""} onChange={(e) => elegirPresupuesto(i, e.target.value || null)}>
                      <option value="">— Elegí el presupuesto —</option>
                      {opciones.map((p) => (
                        <option key={p.id} value={p.id}>{p.codigo ?? "s/código"} · {p.titulo}</option>
                      ))}
                    </select>
                  )}
                </label>
                <label className="block min-w-0">
                  <Rotulo>Línea del presupuesto</Rotulo>
                  {esAgencia ? (
                    <span className="block py-1.5 text-sm text-zinc-400">— (gasto general)</span>
                  ) : !it.presupuesto_id ? (
                    <span className="block py-1.5 text-sm text-zinc-400">—</span>
                  ) : !ls ? (
                    <span className="block py-1.5 text-sm text-zinc-400">Cargando…</span>
                  ) : (
                    <select className="input" value={it.linea_id ?? ""} onChange={(e) => cambiarItem(i, { linea_id: e.target.value || null })}>
                      <option value="">No estaba presupuestado</option>
                      {ls.map((l) => (
                        <option key={l.id} value={l.id}>{l.concepto} · ppto {pesos(l.costo)}</option>
                      ))}
                    </select>
                  )}
                </label>
                <button
                  type="button"
                  className="justify-self-end rounded px-2 py-1 text-zinc-400 hover:bg-zinc-100 hover:text-red-700 disabled:opacity-30"
                  title="Quitar ítem"
                  disabled={f.items.length === 1}
                  onClick={() => setF((x) => conTotal({ ...x, items: x.items.filter((_, j) => j !== i) }))}
                >
                  ✕
                </button>
              </div>
            );
          })}
          <button type="button" className="mt-2 text-sm text-blue-700 hover:underline" onClick={() => setF((x) => ({ ...x, items: [...x.items, itemVacio()] }))}>
            + Agregar ítem
          </button>
        </div>

        <div className="grid gap-6 lg:grid-cols-[minmax(0,26rem)_minmax(0,1fr)]">
          <table className="w-full text-sm">
            <tbody>
              <tr><td className="td">Neto</td><td className="td text-right tabular-nums">{pesos(tot.neto)}</td></tr>
              <tr><td className="td">IVA</td><td className="td text-right tabular-nums">{pesos(tot.iva)}</td></tr>
              <tr>
                <td className="td">Percepciones / otros impuestos</td>
                <td className="td w-40">
                  <CampoPesos
                    etiqueta="Percepciones"
                    className="input text-right tabular-nums"
                    valor={f.percepciones || null}
                    onCambio={(v) => setF((x) => conTotal({ ...x, percepciones: v ?? 0 }))}
                  />
                </td>
              </tr>
              <tr className="font-semibold"><td className="td">Total</td><td className="td text-right tabular-nums">{pesos(tot.total)}</td></tr>
            </tbody>
          </table>

          <div className="min-w-0">
            <div className="mb-2 flex items-center gap-2 text-sm">
              <b>Pago</b> · en
              <input
                type="number"
                min={1}
                max={36}
                className="input w-16"
                value={f.cuotas.length}
                onChange={(e) => setF((x) => conTotal(x, Math.min(36, Math.max(1, Number(e.target.value) || 1))))}
              />
              {f.cuotas.length === 1 ? "cuota" : "cuotas"}
            </div>
            <div className="hidden grid-cols-[4rem_10rem_9rem_minmax(0,1fr)] gap-2 border-b border-zinc-200 bg-zinc-50 px-2 py-2 text-xs font-medium uppercase tracking-wide text-zinc-500 sm:grid">
              <span>Cuota</span><span>Vence</span><span className="text-right">Importe</span><span>Estado</span>
            </div>
            {f.cuotas.map((c, i) => (
              <div key={i} className="grid grid-cols-2 items-center gap-2 border-b border-zinc-100 px-2 py-1.5 text-sm sm:grid-cols-[4rem_10rem_9rem_minmax(0,1fr)]">
                <span>{c.numero} de {f.cuotas.length}</span>
                <input type="date" aria-label="Vence" className="input" value={c.vencimiento ?? ""} onChange={(e) => cambiarCuota(i, { vencimiento: e.target.value || null })} />
                <CampoPesos etiqueta="Importe" className="input text-right tabular-nums" valor={c.importe} onCambio={(v) => cambiarCuota(i, { importe: v ?? 0 })} />
                <span className="flex flex-wrap items-center gap-2">
                  <label className="flex items-center gap-1">
                    <input
                      type="checkbox"
                      checked={c.pagada}
                      onChange={(e) => cambiarCuota(i, { pagada: e.target.checked, fecha_pago: e.target.checked ? (c.fecha_pago ?? new Date().toISOString().slice(0, 10)) : null })}
                    />
                    Pagada
                  </label>
                  {c.pagada && (
                    <input type="date" aria-label="Fecha de pago" className="input w-40" value={c.fecha_pago ?? ""} onChange={(e) => cambiarCuota(i, { fecha_pago: e.target.value || null })} />
                  )}
                </span>
              </div>
            ))}
            {r2(f.cuotas.reduce((s, c) => s + c.importe, 0)) !== tot.total && (
              <p className="mt-2 rounded-md bg-amber-50 px-3 py-2 text-sm text-amber-900">
                Las cuotas suman {pesos(r2(f.cuotas.reduce((s, c) => s + c.importe, 0)))} y el total es {pesos(tot.total)}.
              </p>
            )}
          </div>
        </div>

        <label className="block text-sm">
          Observaciones
          <input className="input mt-1" value={f.observaciones ?? ""} onChange={(e) => cambiar({ observaciones: e.target.value })} />
        </label>
      </section>

      <div className="flex flex-wrap items-center justify-end gap-3">
        {mensaje && <span className={`text-sm ${mensaje.ok ? "text-green-700" : "text-red-700"}`}>{mensaje.texto}</span>}
        {f.id && <button type="button" className="btn-sec text-red-700" disabled={pendiente} onClick={eliminar}>Eliminar</button>}
        <Link className="btn-sec" href="/compras">Volver</Link>
        <button type="button" className="btn" disabled={pendiente} onClick={guardar}>{pendiente ? "Guardando…" : "Guardar factura"}</button>
      </div>
    </div>
  );
}
