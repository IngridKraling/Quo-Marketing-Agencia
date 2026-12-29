"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useEffect, useState, useTransition } from "react";
import { buscarCompraEnSigma, eliminarFacturaCompra, enviarCompraSigma, type CompraYaEnSigma, guardarFacturaCompra, lineasParaCompra } from "@/app/actions";
import { SelectorBuscable } from "@/components/selector-buscable";
import { CampoPesos } from "@/components/campo-pesos";
import {
  COMPROBANTES,
  CUENTA_IVA,
  EMPRESAS,
  IMPS,
  esPercepcion,
  impDeCuenta,
  impPorDefecto,
  lineasIva,
  repartirCuotas,
  signo,
  sumarDias,
  textoCuenta,
  totalesCompra,
  type CuentaSigma,
  type CuotaCompra,
  type ItemCompra,
} from "@/lib/compras";
import { fecha as fechaCorta, pesos, PRIMER_DIA } from "@/lib/formato";

export type PresupuestoCompra = { id: string; codigo: string | null; titulo: string; area_id: string | null; costos_cerrados_at?: string | null };
export type LineaCompra = { id: string; concepto: string; costo: number };
export type ProveedorCompra = { nombre: string; codigo: string | null };
export type EstadoSigma = { estado: "sin_enviar" | "enviada" | "error"; enviadaAt: string | null; respuesta: string | null };
export type FacturaCompraDatos = {
  id?: string;
  proveedor_nombre: string;
  /** Código en Sigma, solo si el proveedor todavía no está en la lista. */
  proveedor_sigma?: string | null;
  empresa: "0001" | "0003";
  tipo: string;
  numero: string;
  fecha: string;
  observaciones: string | null;
  items: ItemCompra[];
  cuotas: CuotaCompra[];
};

const filaVacia = (tipo: string): ItemCompra => ({ cuenta_id: null, descripcion: "", neto: 0, imp: impPorDefecto(tipo), presupuesto_id: null, linea_id: null });
const r2 = (n: number) => Math.round(n * 100) / 100;
const num = (n: number) => n.toLocaleString("es-AR", { minimumFractionDigits: 2, maximumFractionDigits: 2 });

/** Rótulo de la columna en el celular (en pantallas grandes está en el encabezado de la tabla). */
const Rotulo = ({ children }: { children: string }) => <span className="mb-0.5 block text-xs text-zinc-500 lg:sr-only">{children}</span>;

/**
 * Carga de una factura de compra como en Sigma: cabecera, registro contable (una fila por cuenta, las percepciones
 * son una fila más y el IVA lo arma la app) y plazos de pago. Cada fila de costo dice a qué presupuesto pertenece
 * (con una cuenta de Agencia y sin presupuesto, es gasto general). Se guarda y se manda a Sigma.
 */
export function EditorCompra({
  inicial,
  sigma,
  sigmaConectado,
  cuentas,
  areas,
  presupuestos,
  proveedores,
  lineasIniciales,
}: {
  inicial: FacturaCompraDatos;
  sigma: EstadoSigma;
  sigmaConectado: boolean;
  cuentas: CuentaSigma[];
  areas: { id: string; nombre: string; prefijo: string }[];
  presupuestos: PresupuestoCompra[];
  proveedores: ProveedorCompra[];
  lineasIniciales: Record<string, LineaCompra[]>;
}) {
  const router = useRouter();
  const [f, setF] = useState(inicial);
  const [lineas, setLineas] = useState(lineasIniciales);
  const [mensaje, setMensaje] = useState<{ ok: boolean; texto: string } | null>(null);
  const [pendiente, startTransition] = useTransition();

  const enviada = sigma.estado === "enviada";
  const areaAgencia = areas.find((a) => a.prefijo === "AG")?.id ?? null;
  const cuentaPorId = new Map(cuentas.map((c) => [c.id, c]));
  const grupos = [...new Map(cuentas.map((c) => [c.codigo, `${c.codigo} · ${c.cuenta}`]))];
  const tot = totalesCompra(f.items);
  const iva = lineasIva(f.items);
  const proveedor = proveedores.find((p) => p.nombre.toLowerCase() === f.proveedor_nombre.trim().toLowerCase());
  const esNC = signo(f.tipo) < 0;

  // ¿Ya está cargada en Sigma? (mismo proveedor y número). Solo mientras no se mandó desde acá.
  const provSigma = proveedor?.codigo || f.proveedor_sigma || "";
  const [yaEnSigma, setYaEnSigma] = useState<{ clave: string; f: CompraYaEnSigma } | null>(null);
  const claveBuscada = `${provSigma}|${f.numero.trim()}`;
  useEffect(() => {
    if (enviada || !provSigma || !/\d+\D+\d+/.test(f.numero)) return;
    let vigente = true;
    const t = setTimeout(async () => {
      const r = await buscarCompraEnSigma(provSigma, f.numero);
      if (vigente) setYaEnSigma(r.encontrada ? { clave: claveBuscada, f: r.encontrada } : null);
    }, 600);
    return () => {
      vigente = false;
      clearTimeout(t);
    };
  }, [enviada, provSigma, f.numero, claveBuscada]);
  const repetida = !enviada && yaEnSigma?.clave === claveBuscada ? yaEnSigma.f : null;

  /** Cambia algo que mueve el total: las cuotas se vuelven a repartir (conservando plazos y pagos). */
  function conTotal(sig: FacturaCompraDatos, cant = sig.cuotas.length): FacturaCompraDatos {
    const total = totalesCompra(sig.items).total;
    const nuevas = repartirCuotas(total, cant, sig.fecha).map((c, i) => {
      const vieja = sig.cuotas[i];
      if (!vieja) return c;
      const plazo = vieja.plazo ?? c.plazo;
      return { ...c, plazo, vencimiento: plazo != null && sig.fecha ? sumarDias(sig.fecha, plazo) : vieja.vencimiento, pagada: vieja.pagada, fecha_pago: vieja.fecha_pago };
    });
    return { ...sig, cuotas: nuevas };
  }

  const cambiar = (cambios: Partial<FacturaCompraDatos>) => setF((x) => ({ ...x, ...cambios }));
  const cambiarItem = (i: number, cambios: Partial<ItemCompra>, recalcular = false) =>
    setF((x) => {
      const sig = { ...x, items: x.items.map((it, j) => (j === i ? { ...it, ...cambios } : it)) };
      return recalcular ? conTotal(sig) : sig;
    });
  const cambiarCuota = (i: number, cambios: Partial<CuotaCompra>) => setF((x) => ({ ...x, cuotas: x.cuotas.map((c, j) => (j === i ? { ...c, ...cambios } : c)) }));

  /** Factura A ↔ B/C: las filas de costo pasan a G21 o EXE. */
  function cambiarTipo(tipo: string) {
    const antes = impPorDefecto(f.tipo);
    const ahora = impPorDefecto(tipo);
    setF((x) => conTotal({ ...x, tipo, items: antes === ahora ? x.items : x.items.map((it) => (esPercepcion(it.imp) ? it : { ...it, imp: ahora })) }));
  }

  /** Al cambiar la fecha, los vencimientos se corren (mismos plazos). */
  function cambiarFecha(fecha: string) {
    setF((x) => ({ ...x, fecha, cuotas: x.cuotas.map((c) => (c.plazo != null && fecha ? { ...c, vencimiento: sumarDias(fecha, c.plazo) } : c)) }));
  }

  async function cargarLineas(presupuestoId: string) {
    if (lineas[presupuestoId]) return;
    const ls = await lineasParaCompra(presupuestoId);
    setLineas((x) => ({ ...x, [presupuestoId]: ls }));
  }

  function elegirCuenta(i: number, cuentaId: string | null) {
    const c = cuentaId ? cuentaPorId.get(cuentaId) : null;
    const it = f.items[i];
    const p = presupuestos.find((x) => x.id === it.presupuesto_id);
    // Percepciones: su Imp. y sin presupuesto. Costo: el presupuesto tiene que ser del área de la cuenta.
    const impCuenta = c ? impDeCuenta(c.codigo) : null;
    const imp = enviada ? it.imp : (impCuenta ?? (esPercepcion(it.imp) ? impPorDefecto(f.tipo) : it.imp));
    const sacar = !!impCuenta || (!!c && !!p && !!c.area_id && p.area_id !== c.area_id);
    cambiarItem(i, { cuenta_id: cuentaId, imp, ...(sacar ? { presupuesto_id: null, linea_id: null } : {}) }, imp !== it.imp);
  }

  function elegirPresupuesto(i: number, presupuestoId: string | null) {
    cambiarItem(i, { presupuesto_id: presupuestoId, linea_id: null, todo_presupuesto: false });
    if (presupuestoId) void cargarLineas(presupuestoId);
  }

  function guardar(mandar: boolean) {
    setMensaje(null);
    startTransition(async () => {
      const r = await guardarFacturaCompra({ ...f, observaciones: f.observaciones ?? "", proveedor_sigma: proveedor?.codigo ? null : (f.proveedor_sigma ?? null) });
      if (!r.ok || !r.id) return setMensaje({ ok: false, texto: r.mensaje });
      if (mandar) {
        const e = await enviarCompraSigma(r.id);
        setMensaje({ ok: !!e?.ok, texto: e?.ok ? e.mensaje : `Se guardó, pero no se mandó. ${e?.mensaje ?? ""}` });
      } else setMensaje({ ok: true, texto: r.mensaje });
      if (!f.id) router.replace(`/compras/${r.id}`);
      else router.refresh();
    });
  }

  function eliminar() {
    if (!f.id || !confirm(enviada ? "Esta factura ya está en Sigma: se borra solo de la app. ¿Eliminarla?" : "¿Eliminar esta factura de compra?")) return;
    startTransition(async () => {
      const r = await eliminarFacturaCompra(f.id!);
      if (r?.ok) router.push("/compras");
      else setMensaje({ ok: false, texto: r?.mensaje ?? "No se pudo eliminar" });
    });
  }

  const cols = "lg:grid-cols-[minmax(0,1.6fr)_9rem_8rem_minmax(0,1.5fr)_minmax(0,1fr)_2rem]";
  const totalCuotas = r2(f.cuotas.reduce((s, c) => s + c.importe, 0));

  return (
    <div className="space-y-4">
      <EstadoEnSigma sigma={sigma} />

      <section className="card space-y-4">
        <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-[minmax(0,1.3fr)_minmax(0,2fr)_minmax(0,1.2fr)_minmax(0,1.2fr)_10rem]">
          <label className="text-sm">
            Empresa
            <select className="input mt-1" disabled={enviada} value={f.empresa} onChange={(e) => cambiar({ empresa: e.target.value as FacturaCompraDatos["empresa"] })}>
              {EMPRESAS.map((x) => <option key={x.id} value={x.id}>{x.id} · {x.nombre}</option>)}
            </select>
          </label>
          <div className="text-sm">
            <label htmlFor="proveedor-compra">Proveedor</label>
            <input
              id="proveedor-compra"
              className={`input mt-1 ${f.proveedor_nombre && !proveedor?.codigo && !f.proveedor_sigma ? "border-amber-400" : ""}`}
              list="proveedores-compra"
              disabled={enviada}
              value={f.proveedor_nombre}
              onChange={(e) => cambiar({ proveedor_nombre: e.target.value })}
              placeholder="Buscá por nombre"
            />
            <datalist id="proveedores-compra">
              {proveedores.map((p) => <option key={`${p.codigo}-${p.nombre}`} value={p.nombre} label={p.codigo ?? undefined} />)}
            </datalist>
            {proveedor?.codigo ? (
              <span className="mt-0.5 block text-xs text-zinc-500">Código Sigma {proveedor.codigo}</span>
            ) : f.proveedor_nombre ? (
              <span className="mt-1 flex flex-wrap items-center gap-1 text-xs text-amber-800">
                No está en la lista de Sigma. Código en Sigma:
                <input
                  aria-label="Código del proveedor en Sigma"
                  className="input w-24 py-0.5 text-xs"
                  disabled={enviada}
                  value={f.proveedor_sigma ?? ""}
                  onChange={(e) => cambiar({ proveedor_sigma: e.target.value || null })}
                  placeholder="00031"
                />
              </span>
            ) : null}
          </div>
          <label className="text-sm">
            Comprobante
            <select className="input mt-1" disabled={enviada} value={f.tipo} onChange={(e) => cambiarTipo(e.target.value)}>
              {COMPROBANTES.map((c) => <option key={c.id} value={c.id}>{c.id} · {c.nombre}</option>)}
            </select>
          </label>
          <label className="text-sm">
            Número
            <input className="input mt-1" disabled={enviada} maxLength={20} value={f.numero} onChange={(e) => cambiar({ numero: e.target.value })} placeholder="00001-000000001" />
          </label>
          <label className="text-sm">
            Fecha factura
            <input type="date" min={PRIMER_DIA} disabled={enviada} className="input mt-1" value={f.fecha} onChange={(e) => cambiarFecha(e.target.value)} />
          </label>
        </div>
        {repetida && (
          <p className="rounded-md border border-orange-300 bg-orange-50 px-3 py-2 text-sm text-orange-900">
            ⚠️ <b>Esta factura ya está cargada en Sigma</b> ({repetida.comprobante} · {fechaCorta(repetida.fecha)} · {pesos(repetida.total)} · empresa {repetida.empresa}). Si la mandás de nuevo, Sigma la va a rechazar.
          </p>
        )}
        <label className="block text-sm">
          Observación <span className="text-xs text-zinc-500">(va a Sigma, hasta 80 letras)</span>
          <input className="input mt-1" maxLength={80} value={f.observaciones ?? ""} onChange={(e) => cambiar({ observaciones: e.target.value })} placeholder="PLAN DE MEDIOS - CERVEZA NORTE - AGOSTO" />
        </label>

        <div className="grid gap-6 xl:grid-cols-[minmax(0,1fr)_22rem]">
          <div className="min-w-0">
            <h2 className="mb-2 text-sm font-semibold">
              Registro contable <span className="font-normal text-zinc-500">· una fila por cuenta, como en Sigma. Las percepciones son una fila más.</span>
            </h2>
            <div className={`hidden gap-2 rounded-t-md border-b border-zinc-200 bg-zinc-50 px-2 py-2 text-xs font-medium uppercase tracking-wide text-zinc-500 lg:grid ${cols}`}>
              <span>Cuenta</span>
              <span>Imp.</span>
              <span className="text-right">Monto</span>
              <span>Pertenece a (presupuesto · línea)</span>
              <span>Observación</span>
              <span />
            </div>
            {f.items.map((it, i) => {
              const cuenta = it.cuenta_id ? cuentaPorId.get(it.cuenta_id) : undefined;
              const percepcion = esPercepcion(it.imp);
              const esAgencia = !!cuenta && cuenta.area_id === areaAgencia;
              const opciones = presupuestos.filter((p) => p.id === it.presupuesto_id || (!p.costos_cerrados_at && (!cuenta?.area_id || p.area_id === cuenta.area_id)));
              const ls = it.presupuesto_id ? lineas[it.presupuesto_id] : undefined;
              return (
                <div key={i} className={`grid items-end gap-2 border-b border-zinc-100 px-2 py-2 sm:grid-cols-2 ${cols} lg:items-center`}>
                  <label className="block min-w-0">
                    <Rotulo>Cuenta</Rotulo>
                    <SelectorBuscable
                      etiqueta="Cuenta"
                      className={!it.cuenta_id ? "border-amber-400" : ""}
                      placeholder="— Elegí la cuenta (escribí para buscar) —"
                      valor={it.cuenta_id}
                      onCambio={(v) => elegirCuenta(i, v)}
                      opciones={grupos.flatMap(([codigo, rotulo]) =>
                        cuentas.filter((c) => c.codigo === codigo && (c.activo !== false || c.id === it.cuenta_id)).map((c) => ({ valor: c.id, texto: textoCuenta(c), grupo: rotulo })),
                      )}
                    />
                  </label>
                  <label className="block min-w-0">
                    <Rotulo>Imp.</Rotulo>
                    <select className="input" disabled={enviada} value={it.imp} onChange={(e) => cambiarItem(i, { imp: e.target.value, ...(esPercepcion(e.target.value) ? { presupuesto_id: null, linea_id: null } : {}) }, true)}>
                      {IMPS.map((x) => <option key={x.id} value={x.id}>{x.nombre}</option>)}
                    </select>
                  </label>
                  <div className="min-w-0">
                    <Rotulo>Monto</Rotulo>
                    {enviada ? (
                      <span className="block py-1.5 text-right tabular-nums">{num(it.neto)}</span>
                    ) : (
                      <CampoPesos etiqueta="Monto" className="input text-right tabular-nums" valor={it.neto || null} onCambio={(v) => cambiarItem(i, { neto: v ?? 0 }, true)} />
                    )}
                  </div>
                  <div className="min-w-0 space-y-1">
                    <Rotulo>Pertenece a</Rotulo>
                    {percepcion || (cuenta && !cuenta.area_id) ? (
                      <span className="block py-1.5 text-sm text-zinc-400">— (impuesto)</span>
                    ) : (
                      <>
                        <select
                          aria-label="Presupuesto"
                          className={`input ${!it.presupuesto_id && !esAgencia ? "border-amber-400" : ""}`}
                          value={it.presupuesto_id ?? ""}
                          onChange={(e) => elegirPresupuesto(i, e.target.value || null)}
                        >
                          <option value="">{esAgencia ? "🏢 Agencia · gasto general" : "— Elegí el presupuesto —"}</option>
                          {opciones.map((p) => (
                            <option key={p.id} value={p.id}>{p.codigo ?? "s/código"} · {p.titulo}</option>
                          ))}
                        </select>
                        {it.presupuesto_id &&
                          (!ls ? (
                            <span className="block text-xs text-zinc-400">Cargando líneas…</span>
                          ) : (
                            <select
                              aria-label="Línea del presupuesto"
                              className="input"
                              value={it.linea_id ?? (it.todo_presupuesto ? "todo" : "")}
                              onChange={(e) => cambiarItem(i, e.target.value === "todo" ? { linea_id: null, todo_presupuesto: true } : { linea_id: e.target.value || null, todo_presupuesto: false })}
                            >
                              <option value="todo">Todo el presupuesto (la factura no detalla)</option>
                              <option value="">Línea: no estaba presupuestado</option>
                              {ls.map((l) => (
                                <option key={l.id} value={l.id}>Línea: {l.concepto} · ppto {pesos(l.costo)}</option>
                              ))}
                            </select>
                          ))}
                      </>
                    )}
                  </div>
                  <label className="block min-w-0">
                    <Rotulo>Observación</Rotulo>
                    <input className="input" maxLength={100} value={it.descripcion} onChange={(e) => cambiarItem(i, { descripcion: e.target.value })} placeholder={percepcion ? "" : "Qué se compró"} />
                  </label>
                  <button
                    type="button"
                    className="justify-self-end rounded px-2 py-1 text-zinc-400 hover:bg-zinc-100 hover:text-red-700 disabled:opacity-30"
                    title="Quitar fila"
                    disabled={f.items.length === 1 || enviada}
                    onClick={() => setF((x) => conTotal({ ...x, items: x.items.filter((_, j) => j !== i) }))}
                  >
                    ✕
                  </button>
                </div>
              );
            })}
            {iva.map((l) => (
              <div key={l.imp} className={`grid gap-2 border-b border-zinc-100 bg-zinc-50 px-2 py-2 text-sm text-zinc-500 sm:grid-cols-2 ${cols}`}>
                <span className="min-w-0 truncate"><span className="font-mono text-xs">{CUENTA_IVA}</span> CREDITO FISCAL I.V.A.(COMPRAS)</span>
                <span>{l.imp}</span>
                <span className="text-right tabular-nums">{num(l.monto)}</span>
                <span className="text-xs lg:col-span-3">se calcula solo</span>
              </div>
            ))}
            {!enviada && (
              <button type="button" className="mt-2 text-sm text-blue-700 hover:underline" onClick={() => setF((x) => ({ ...x, items: [...x.items, filaVacia(x.tipo)] }))}>
                + Agregar fila
              </button>
            )}
            <p className="mt-1 text-xs text-zinc-500">
              En «Cuenta» podés tipear el número para buscar (70007…). Las percepciones: cuenta 8013 con la provincia (IIBB) o 8007 (IVA).
            </p>
          </div>

          <div className="min-w-0 space-y-4">
            <div>
              <div className="mb-2 flex items-center gap-2 text-sm">
                <b>Plazos de pago</b> · en
                <input
                  type="number"
                  min={1}
                  max={36}
                  aria-label="Cantidad de cuotas"
                  className="input w-16"
                  value={f.cuotas.length}
                  onChange={(e) => setF((x) => conTotal(x, Math.min(36, Math.max(1, Number(e.target.value) || 1))))}
                />
                {f.cuotas.length === 1 ? "cuota" : "cuotas"}
              </div>
              <table className="w-full text-sm">
                <thead>
                  <tr className="border-b border-zinc-200 bg-zinc-50 text-left text-xs uppercase tracking-wide text-zinc-500">
                    <th className="px-1 py-1.5 font-medium">C</th>
                    <th className="px-1 py-1.5 font-medium">Plazo</th>
                    <th className="px-1 py-1.5 font-medium">Vence</th>
                    <th className="px-1 py-1.5 text-right font-medium">Importe</th>
                    <th className="px-1 py-1.5 font-medium">Pagada</th>
                  </tr>
                </thead>
                <tbody>
                  {f.cuotas.map((c, i) => (
                    <tr key={i} className="border-b border-zinc-100">
                      <td className="px-1 py-1">{c.numero}</td>
                      <td className="px-1 py-1">
                        <input
                          type="number"
                          min={0}
                          aria-label="Plazo en días"
                          className="input w-16"
                          value={c.plazo ?? ""}
                          onChange={(e) => {
                            const plazo = e.target.value === "" ? null : Math.max(0, Number(e.target.value));
                            cambiarCuota(i, { plazo, vencimiento: plazo != null && f.fecha ? sumarDias(f.fecha, plazo) : c.vencimiento });
                          }}
                        />
                      </td>
                      <td className="px-1 py-1 whitespace-nowrap">{c.vencimiento ? fechaCorta(c.vencimiento) : "—"}</td>
                      <td className="px-1 py-1">
                        <CampoPesos etiqueta="Importe" className="input w-28 text-right tabular-nums" valor={c.importe} onCambio={(v) => cambiarCuota(i, { importe: v ?? 0 })} />
                      </td>
                      <td className="px-1 py-1 text-center">
                        <input
                          type="checkbox"
                          aria-label="Pagada"
                          checked={c.pagada}
                          onChange={(e) => cambiarCuota(i, { pagada: e.target.checked, fecha_pago: e.target.checked ? (c.fecha_pago ?? new Date().toISOString().slice(0, 10)) : null })}
                        />
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
              <p className="mt-1 text-xs text-zinc-500">Plazo en días desde la fecha de la factura. Los plazos quedan en la app (Sigma los toma del proveedor).</p>
              {totalCuotas !== tot.total && (
                <p className="mt-2 rounded-md bg-amber-50 px-3 py-2 text-sm text-amber-900">
                  Las cuotas suman {pesos(totalCuotas)} y el total es {pesos(tot.total)}.
                </p>
              )}
            </div>
            <table className="w-full text-sm">
              <tbody>
                <tr><td className="py-0.5">Subtotal</td><td className="py-0.5 text-right tabular-nums">{pesos(tot.neto)}</td></tr>
                <tr><td className="py-0.5">IVA</td><td className="py-0.5 text-right tabular-nums">{pesos(tot.iva)}</td></tr>
                <tr><td className="py-0.5">Percepciones</td><td className="py-0.5 text-right tabular-nums">{pesos(tot.percepciones)}</td></tr>
                <tr className="border-t border-zinc-200 text-base font-semibold">
                  <td className="pt-1">Total</td>
                  <td className="pt-1 text-right tabular-nums">{pesos(tot.total)}</td>
                </tr>
              </tbody>
            </table>
            {esNC && <p className="text-xs text-zinc-500">Nota de crédito: en la app resta del costo y del total.</p>}
          </div>
        </div>
      </section>

      <div className="flex flex-wrap items-center justify-end gap-3">
        {mensaje && <span className={`text-sm ${mensaje.ok ? "text-green-700" : "text-red-700"}`}>{mensaje.texto}</span>}
        {f.id && <button type="button" className="btn-sec text-red-700" disabled={pendiente} onClick={eliminar}>Eliminar</button>}
        <Link className="btn-sec" href="/compras">Volver</Link>
        <button type="button" className={enviada || !sigmaConectado ? "btn" : "btn-sec"} disabled={pendiente} onClick={() => guardar(false)}>
          {pendiente ? "Guardando…" : "Guardar"}
        </button>
        {!enviada && sigmaConectado && (
          <button type="button" className="btn bg-blue-700 hover:bg-blue-800" disabled={pendiente} onClick={() => guardar(true)}>
            {pendiente ? "Enviando…" : "Guardar y enviar a Sigma →"}
          </button>
        )}
      </div>
      {!enviada && sigmaConectado && (
        <p className="text-right text-xs text-zinc-500">Antes de mandar, la app le pregunta a Sigma si está todo bien. Si algo no cierra, avisa y no manda nada.</p>
      )}
    </div>
  );
}

/** Cómo está la factura en Sigma. */
function EstadoEnSigma({ sigma }: { sigma: EstadoSigma }) {
  if (sigma.estado === "enviada")
    return (
      <p className="rounded-md bg-green-50 px-3 py-2 text-sm text-green-900">
        ✅ <b>Enviada a Sigma</b>
        {sigma.enviadaAt && ` el ${new Date(sigma.enviadaAt).toLocaleString("es-AR", { dateStyle: "short", timeStyle: "short" })}`}. Queda para grabarla en Sigma desde{" "}
        <b>«Ingresar compras (API)»</b>. Si hay que corregir algo, se corrige en Sigma; acá podés cambiar la cuenta, el presupuesto y los pagos.
      </p>
    );
  if (sigma.estado === "error")
    return (
      <p className="rounded-md bg-red-50 px-3 py-2 text-sm text-red-900">
        ⚠ <b>Sigma no la aceptó:</b> {sigma.respuesta ?? "sin detalle"}. Corregila y volvé a mandarla.
      </p>
    );
  return null;
}
