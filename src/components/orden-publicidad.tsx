"use client";

import { AyudaLinea } from "@/components/ayuda";
import { SelectorBuscable } from "@/components/selector-buscable";
import { Fragment, useEffect, useState } from "react";
import type { LineaInput } from "@/app/actions";
import type { Catalogo } from "@/lib/servicios/datos";
import {
  DIAS_SEMANA,
  aplicarPatron,
  calcularMedio,
  copiarMes,
  diaSemana,
  diasDeLaOrden,
  esFinde,
  gruposDeOrden,
  lineaDeOrden,
  medioVacio,
  mesesDeOrden,
  nombreProveedor,
  restoDelTope,
  resumenPorMes,
  totalesOrden,
  type MedioOrden,
  type Orden,
} from "@/lib/orden-publicidad";
import { crearExcelOrden } from "@/lib/orden-excel";
import { descargarBytes } from "@/lib/excel";
import { decimal, pesos, porcentaje } from "@/lib/formato";
import { CampoNumero } from "@/components/campo-numero";
import { CampoPesos } from "@/components/campo-pesos";
import { buscarEmisora, tipoEmisora, type MedioProveedor } from "@/lib/medios-proveedor";

/** Markup como porcentaje sobre el costo: × 1,4 → "40 %". */
const markupPct = (m: number) => porcentaje(Math.round((m - 1) * 10000) / 100);
const nombrePlaza = (m: MedioOrden) => m.plaza.trim();

/**
 * Orden de publicidad (Proyectos especiales → Plan de medios): medios por provincia, pases por día.
 * Es una línea del presupuesto: cada cambio actualiza su costo (con la comisión de agencia) y su venta.
 * La primera orden del presupuesto toma la campaña y las fechas de arriba (principal): no repite esos campos.
 */
export function OrdenPublicidad({
  linea,
  orden: o,
  params,
  marca,
  congelado,
  proveedores,
  setLinea,
  quitar,
  principal = false,
  emisoras = [],
}: {
  /** Emisoras cargadas en Proveedores: al elegir una se completan el proveedor, Radio/TV y la provincia. */
  emisoras?: MedioProveedor[];
  linea: LineaInput;
  orden: Orden;
  params: Catalogo["parametros"];
  marca: string | null;
  congelado: boolean;
  proveedores: string[];
  setLinea: (id: string, c: Partial<LineaInput>) => void;
  quitar: (id: string) => void;
  principal?: boolean;
}) {
  const markupDefault = params.markupTramo ?? params.markupDefault;
  const cambiar = (cambios: Partial<Orden>) => {
    const nueva = { ...o, ...cambios };
    setLinea(linea.id, { ...lineaDeOrden(nueva, markupDefault), orden_publicidad: nueva });
  };
  const setMedio = (id: string, c: Partial<MedioOrden>) => cambiar({ medios: o.medios.map((m) => (m.id === id ? { ...m, ...c } : m)) });

  // Si cambia el markup del presupuesto (tramo), la línea se pone al día.
  const esperado = lineaDeOrden(o, markupDefault);
  useEffect(() => {
    if (congelado) return;
    if (esperado.cotizacion_total !== linea.cotizacion_total || esperado.markup !== linea.markup) {
      setLinea(linea.id, { ...esperado, orden_publicidad: o });
    }
  });

  const dias = diasDeLaOrden(o);
  const meses = mesesDeOrden(o.desde, o.hasta);
  const grupos = gruposDeOrden(o.medios);
  const plazas = grupos.map((g) => g.plaza);
  // Subtotal de un grupo (proveedor o provincia): pases, costo y venta de toda la campaña.
  const subtotal = (medios: MedioOrden[]) => totalesOrden(o, markupDefault, medios);
  const listaProv = `prov-orden-${linea.id}`;
  const listaEmisoras = `emisoras-orden-${linea.id}`;
  const deEmisoras = emisoras.filter((e) => e.clase === "emisora");
  const cambiarEmisora = (m: MedioOrden, texto: string) => {
    const e = buscarEmisora(deEmisoras, texto);
    if (!e) return setMedio(m.id, { radio: texto });
    // El proveedor solo se completa si la fila todavía no tiene: así la emisora no se va de debajo de su proveedor.
    setMedio(m.id, { radio: e.nombre, ...(!nombreProveedor(m) && e.proveedor ? { proveedor: e.proveedor } : {}), tipo: tipoEmisora(e), ...(!m.plaza.trim() && e.provincia ? { plaza: e.provincia } : {}) });
  };
  const sinPases = !o.medios.some((m) => Object.values(m.pases).some((v) => v > 0));
  const conNombre = o.medios.some((m) => m.radio.trim());

  const renombrarPlaza = (vieja: string, nueva: string) => cambiar({ medios: o.medios.map((m) => (nombrePlaza(m) === vieja ? { ...m, plaza: nueva } : m)) });
  const renombrarProveedor = (plaza: string, viejo: string, nuevo: string) =>
    cambiar({ medios: o.medios.map((m) => (nombrePlaza(m) === plaza && nombreProveedor(m) === viejo ? { ...m, proveedor: nuevo || null } : m)) });
  /** Emisora nueva debajo de las de un proveedor (copia tipo, horario y duración de la última). */
  const agregarMedio = (plaza: string, proveedor: string) => {
    const delGrupo = o.medios.filter((m) => nombrePlaza(m) === plaza && nombreProveedor(m) === proveedor);
    const ultimo = delGrupo[delGrupo.length - 1];
    const nuevo = { ...medioVacio(plaza, ultimo), proveedor: proveedor || null };
    const i = ultimo ? o.medios.indexOf(ultimo) : o.medios.map(nombrePlaza).lastIndexOf(plaza);
    const medios = [...o.medios];
    medios.splice(i < 0 ? medios.length : i + 1, 0, nuevo);
    cambiar({ medios });
  };
  /** Otro proveedor en la provincia: una fila nueva, sin proveedor, al final de la provincia. */
  const otroProveedor = (plaza: string) => {
    const i = o.medios.map(nombrePlaza).lastIndexOf(plaza);
    const nuevo = { ...medioVacio(plaza, o.medios[i]), proveedor: null };
    const medios = [...o.medios];
    medios.splice(i < 0 ? medios.length : i + 1, 0, nuevo);
    cambiar({ medios });
  };
  const otraProvincia = () => cambiar({ medios: [...o.medios, medioVacio(plazas.includes("") ? "Nueva provincia" : "")] });

  return (
    <div className={principal ? "space-y-4" : "space-y-4 rounded-md border border-zinc-200 p-3"}>
      <fieldset disabled={congelado} className="min-w-0 space-y-3">
        {!principal && (
          <div className="flex flex-wrap items-end gap-3">
            <label className="flex flex-col text-sm">Campaña
              <input className="input mt-1 w-64" value={o.campana} placeholder="Ej. Septiembre / Oct 2026" onChange={(e) => cambiar({ campana: e.target.value })} />
            </label>
            <label className="flex flex-col text-sm">Desde
              <input type="date" className="input mt-1" value={o.desde} onChange={(e) => e.target.value && cambiar({ desde: e.target.value, hasta: e.target.value > o.hasta ? e.target.value : o.hasta })} />
            </label>
            <label className="flex flex-col text-sm">Hasta
              <input type="date" className="input mt-1" min={o.desde} value={o.hasta} onChange={(e) => e.target.value && cambiar({ hasta: e.target.value })} />
            </label>
            <label className="flex flex-col text-sm">Marca
              <input className="input mt-1 w-40" value={marca ?? ""} placeholder="Se elige arriba" disabled readOnly />
            </label>
            {!congelado && (
              <button type="button" className="ml-auto text-sm text-red-700 underline hover:text-red-900" onClick={() => window.confirm("¿Quitar esta orden de publicidad del presupuesto?") && quitar(linea.id)}>
                Quitar orden
              </button>
            )}
          </div>
        )}

        {!congelado && sinPases && (
          <ol className="grid gap-x-6 gap-y-1 rounded-md bg-sky-50 px-3 py-2 text-sm text-sky-900 lg:grid-cols-3">
            <li><b>1.</b> Escribí la provincia y cargá cada emisora con su costo por segundo.</li>
            <li><b>2.</b> Abajo, cargá los pases de cada día.</li>
            <li><b>3.</b> En el Resumen, la comisión de agencia y los Excel.</li>
          </ol>
        )}

        <datalist id={listaProv}>{proveedores.map((x) => <option key={x} value={x} />)}</datalist>
        <datalist id={listaEmisoras}>
          {deEmisoras.map((e) => <option key={e.id} value={e.nombre} label={[tipoEmisora(e) === "tv" ? "TV" : "Radio", e.proveedor, e.provincia].filter(Boolean).join(" · ")} />)}
        </datalist>
        <div className="-mx-3 overflow-x-auto px-3">
          <table className="w-full min-w-[1040px]">
            <thead>
              <tr>
                <th className="w-6" />
                <th className="th">Tipo</th>
                <th className="th w-[30%]">Emisora / programa</th>
                <th className="th w-[12%]">Horario</th>
                <th className="th">Durac.<br />(seg.)</th>
                <th className="th">Costo x seg.</th>
                <th className="th">Markup</th>
                <th className="th">Venta x seg.</th>
                <th className="th text-right">Pases</th>
                <th className="th text-right">Costo</th>
                <th className="th text-right">Venta</th>
              </tr>
            </thead>
            <tbody>
              {grupos.map((g) => {
                const tp = subtotal(g.proveedores.flatMap((x) => x.medios));
                const sinProveedor = g.proveedores.some((x) => !x.proveedor);
                return (
                <Fragment key={g.plaza || "sin-provincia"}>
                  {/* Provincia, con el total de todos sus proveedores. */}
                  <tr className="bg-zinc-100">
                    <td colSpan={5} className="td">
                      <span className="mr-2 text-xs font-semibold uppercase tracking-wide text-zinc-500">Provincia</span>
                      <input
                        className="input w-56 font-semibold"
                        aria-label="Provincia"
                        placeholder="Ej. Santiago del Estero"
                        defaultValue={g.plaza}
                        key={g.plaza}
                        onBlur={(e) => e.target.value.trim() !== g.plaza && renombrarPlaza(g.plaza, e.target.value.trim())}
                      />
                    </td>
                    <td colSpan={3} className="td text-right text-xs font-semibold text-zinc-600">Total {g.plaza || "de la provincia"}</td>
                    <td className="td text-right font-semibold tabular-nums">{decimal(tp.pases)}</td>
                    <td className="td whitespace-nowrap text-right font-semibold tabular-nums">{pesos(tp.costoReal)}</td>
                    <td className="td whitespace-nowrap text-right font-semibold tabular-nums">{pesos(tp.venta)}</td>
                  </tr>
                  {g.proveedores.map((pv) => {
                    const tv = subtotal(pv.medios);
                    return (
                      <Fragment key={pv.proveedor || "sin-proveedor"}>
                        {/* Proveedor: se escribe una vez y vale para todas sus emisoras. */}
                        <tr className="bg-zinc-50">
                          <td />
                          <td colSpan={7} className="td">
                            <span className="mr-2 text-xs font-semibold uppercase tracking-wide text-zinc-500">Proveedor</span>
                            <input
                              className="input w-56 font-semibold"
                              list={listaProv}
                              aria-label={`Proveedor en ${g.plaza || "la provincia"}`}
                              placeholder="Elegí o escribí"
                              defaultValue={pv.proveedor}
                              key={pv.proveedor}
                              onBlur={(e) => e.target.value.trim() !== pv.proveedor && renombrarProveedor(g.plaza, pv.proveedor, e.target.value.trim())}
                            />
                          </td>
                          <td className="td text-right text-sm tabular-nums text-zinc-600">{decimal(tv.pases)}</td>
                          <td className="td whitespace-nowrap text-right text-sm tabular-nums text-zinc-600">{pesos(tv.costoReal)}</td>
                          <td className="td whitespace-nowrap text-right text-sm tabular-nums text-zinc-600">{pesos(tv.venta)}</td>
                        </tr>
                        {pv.medios.map((m) => {
                          const r = calcularMedio(m, o.comisionPct, markupDefault, dias);
                          return (
                            <tr key={m.id}>
                              <td className="td w-6 pr-0">
                                {!congelado && (
                                  <button type="button" className="text-zinc-400 hover:text-red-700" aria-label="Quitar medio" title="Quitar" onClick={() => cambiar({ medios: o.medios.filter((x) => x.id !== m.id) })}>✕</button>
                                )}
                              </td>
                              <td className="td">
                                <select className="input w-[4.75rem]" aria-label="Radio o TV" value={m.tipo ?? "radio"} onChange={(e) => setMedio(m.id, { tipo: e.target.value as "radio" | "tv" })}>
                                  <option value="radio">Radio</option>
                                  <option value="tv">TV</option>
                                </select>
                              </td>
                              <td className="td"><input className="input w-full min-w-[12.5rem]" title={m.radio} list={listaEmisoras} aria-label="Emisora / programa" placeholder={m.tipo === "tv" ? "Ej. Canal 7" : "Ej. LA 100"} value={m.radio} onChange={(e) => cambiarEmisora(m, e.target.value)} /></td>
                              <td className="td"><input className="input w-full min-w-[6rem]" title={m.horario} aria-label="Horario" value={m.horario} placeholder="Rotativos" onChange={(e) => setMedio(m.id, { horario: e.target.value })} /></td>
                              <td className="td"><CampoNumero valor={m.duracion} etiqueta="Duración en segundos" className="input w-14 text-right" onCambio={(v) => setMedio(m.id, { duracion: v })} /></td>
                              <td className="td"><CampoPesos valor={m.costoSeg} etiqueta="Costo por segundo" className="input w-28 text-right" onCambio={(v) => setMedio(m.id, { costoSeg: v })} /></td>
                              <td className="td">
                                {r.manual ? (
                                  <span className="block w-14 px-2 text-right text-sm tabular-nums text-amber-800" title="Sale del precio por segundo escrito a mano">{decimal(r.markup)}</span>
                                ) : (
                                  <CampoNumero valor={m.markup} etiqueta="Markup (override)" className="input w-14" placeholder={decimal(markupDefault)} onCambio={(v) => setMedio(m.id, { markup: v })} />
                                )}
                              </td>
                              <td className="td">
                                <div className="flex items-center gap-1">
                                  <CampoPesos
                                    valor={r.ventaSeg}
                                    etiqueta="Venta por segundo"
                                    className={`input w-28 text-right ${r.manual ? "border-amber-300 bg-amber-50 text-amber-900" : ""}`}
                                    onCambio={(v) => setMedio(m.id, { ventaSegManual: v })}
                                  />
                                  {r.manual && !congelado && (
                                    <button type="button" className="text-amber-700 hover:text-amber-900" title="Volver al precio calculado con el markup" aria-label="Volver al precio calculado" onClick={() => setMedio(m.id, { ventaSegManual: null })}>↺</button>
                                  )}
                                </div>
                              </td>
                              <td className="td text-right tabular-nums">{decimal(r.pases)}</td>
                              <td className="td whitespace-nowrap text-right tabular-nums" title={o.comisionPct ? `${pesos(r.costoBruto)} del medio menos ${decimal(o.comisionPct)} % de comisión` : undefined}>{pesos(r.costoReal)}</td>
                              <td className="td whitespace-nowrap text-right tabular-nums">{pesos(r.venta)}</td>
                            </tr>
                          );
                        })}
                        {!congelado && (
                          <tr>
                            <td />
                            <td colSpan={10} className="td">
                              <button type="button" className="btn-sec" onClick={() => agregarMedio(g.plaza, pv.proveedor)}>+ Otra emisora {pv.proveedor ? `de ${pv.proveedor}` : "de este proveedor"}</button>
                            </td>
                          </tr>
                        )}
                      </Fragment>
                    );
                  })}
                  {!congelado && (
                    <tr>
                      <td />
                      <td colSpan={10} className="td">
                        <div className="flex flex-wrap gap-2">
                          {/* Con un proveedor sin nombre todavía, primero se completa ese. */}
                          {!sinProveedor && <button type="button" className="btn-sec" onClick={() => otroProveedor(g.plaza)}>+ Otro proveedor en {g.plaza || "esta provincia"}</button>}
                          {g.plaza === plazas[plazas.length - 1] && <button type="button" className="btn-sec" onClick={otraProvincia}>+ Otra provincia</button>}
                        </div>
                      </td>
                    </tr>
                  )}
                </Fragment>
                );
              })}
            </tbody>
          </table>
        </div>
        {!congelado && !o.medios.length && (
          <button type="button" className="btn-sec" onClick={otraProvincia}>+ Provincia</button>
        )}
        <p className="text-xs text-zinc-500">
          El markup arranca en {markupPct(markupDefault)} y se puede cambiar en cada fila. Costo = costo del medio menos la comisión de agencia. Si escribís la venta por segundo a mano queda en ámbar; con ↺ vuelve al calculado.
        </p>
      </fieldset>

      {conNombre && meses.length > 1 && <ResumenPorMes orden={o} markupDefault={markupDefault} />}
      {conNombre ? (
        <Calendario orden={o} markupDefault={markupDefault} meses={meses} congelado={congelado} plazas={plazas} setMedios={(medios) => cambiar({ medios })} />
      ) : (
        <div className="space-y-2">
          <h3 className="text-sm font-medium">Pases por día</h3>
          <p className="rounded-md border border-dashed border-zinc-300 px-3 py-3 text-sm text-zinc-500">
            Cuando cargues la primera emisora, acá aparece el calendario
            {meses.length > 1 ? ` de ${meses[0].nombre} a ${meses[meses.length - 1].nombre}` : meses.length ? ` de ${meses[0].nombre}` : ""} para poner los pases de cada día.
          </p>
        </div>
      )}
    </div>
  );
}

/**
 * Lo propio de la orden en el Resumen del presupuesto: comisión de agencia, pases y segundos, y las descargas.
 * (La venta, el costo, la contribución y el margen ya están en el Resumen.)
 */
/** Descarga el Excel de la orden (cliente: precio de venta; proveedor: a costo, con la comisión). */
export function descargarExcelOrden(o: Orden, tipo: "cliente" | "proveedor", opciones: { marca: string | null; markupDefault: number }) {
  const nombre = `Orden de publicidad${o.campana.trim() ? ` - ${o.campana.trim()}` : ""} - ${tipo}`.replace(/[\\/:*?"<>|]/g, "-");
  descargarBytes(nombre, crearExcelOrden(o, tipo, opciones));
}

export function ResumenOrden({
  linea,
  orden: o,
  params,
  marca,
  congelado,
  setLinea,
  titulo,
}: {
  linea: LineaInput;
  orden: Orden;
  params: Catalogo["parametros"];
  marca: string | null;
  congelado: boolean;
  setLinea: (id: string, c: Partial<LineaInput>) => void;
  /** Si hay más de una orden en el presupuesto, el nombre de cada una. */
  titulo?: string;
}) {
  const markupDefault = params.markupTramo ?? params.markupDefault;
  const t = totalesOrden(o, markupDefault);
  const cambiar = (cambios: Partial<Orden>) => {
    const nueva = { ...o, ...cambios };
    setLinea(linea.id, { ...lineaDeOrden(nueva, markupDefault), orden_publicidad: nueva });
  };
  const resto = restoDelTope(o, t.venta);
  const descargarCliente = () => descargarExcelOrden(o, "cliente", { marca, markupDefault });
  const descargarProveedor = () => descargarExcelOrden(o, "proveedor", { marca, markupDefault });

  return (
    <div className="mt-2 space-y-2 rounded-lg border border-zinc-200 bg-zinc-50/60 p-2.5">
      <p className="text-xs font-semibold uppercase tracking-wide text-zinc-500">{titulo ?? "Orden de publicidad"}</p>
      <div className="flex items-center justify-between gap-2 text-[13px]">
        <span>
          Comisión de agencia
          <span className="block text-[11px] text-zinc-500">la da el proveedor, puede variar</span>
        </span>
        <fieldset disabled={congelado} className="flex items-center gap-1">
          <CampoNumero valor={o.comisionPct || null} etiqueta="Comisión de agencia %" className="input w-16 text-right" placeholder="0" onCambio={(v) => cambiar({ comisionPct: Math.min(100, v ?? 0) })} />
          <span className="text-zinc-500">%</span>
        </fieldset>
      </div>
      {o.comisionPct > 0 && <Fila label="Comisión sobre el costo" valor={`− ${pesos(t.comision)}`} />}
      <Fila label="Pases · segundos" valor={`${decimal(t.pases)} · ${decimal(t.segundos)}"`} />
      {/* Tope del cliente: cuánto quiere gastar en este plan (venta sin IVA). Verde mientras alcanza, rojo si se pasa. */}
      <div className={`rounded-md border px-3 py-2 text-[13px] ${resto == null ? "border-zinc-200 bg-white" : resto >= 0 ? "border-emerald-300 bg-emerald-50" : "border-red-300 bg-red-50"}`}>
        <p className={`text-[11px] font-semibold uppercase tracking-wide ${resto == null ? "text-zinc-500" : resto >= 0 ? "text-emerald-800" : "text-red-700"}`}>Tope del cliente (sin IVA)</p>
        <fieldset disabled={congelado}>
          <CampoPesos valor={o.tope ?? null} etiqueta="Tope del cliente, sin IVA" className="input mt-1 bg-white text-right" placeholder="Opcional" onCambio={(v) => cambiar({ tope: v && v > 0 ? v : null })} />
        </fieldset>
        {resto != null && (
          <>
            <div className="mt-2 h-2 overflow-hidden rounded-full bg-zinc-200" aria-hidden>
              <div className={`h-full ${resto >= 0 ? "bg-emerald-700" : "bg-red-700"}`} style={{ width: `${Math.min(100, (t.venta / o.tope!) * 100)}%` }} />
            </div>
            <div className="mt-1 flex justify-between gap-2"><span title="Venta de este plan de medios, sin IVA">Usado</span><span className="whitespace-nowrap tabular-nums">{pesos(t.venta)}</span></div>
            <p className={resto >= 0 ? "text-emerald-800" : "font-medium text-red-700"}>
              {resto >= 0 ? "Te quedan" : "Te pasaste"} <b className="tabular-nums">{pesos(Math.abs(resto))}</b>
            </p>
          </>
        )}
      </div>
      <div>
        <p className="mb-1 text-[11px] font-semibold uppercase tracking-wide text-zinc-500">Descargar Excel</p>
        <div className="grid grid-cols-2 gap-1.5">
          <button type="button" className="btn-sec px-2" onClick={descargarCliente} disabled={!o.medios.length} title="Orden completa, con el precio de venta">⬇ Cliente</button>
          <button type="button" className="btn-sec px-2" onClick={descargarProveedor} disabled={!o.medios.length} title="Orden completa a costo, con la comisión de agencia">⬇ Proveedor</button>
        </div>
      </div>
    </div>
  );
}

/** Pases por día, un mes a la vez (pestañas). Sábados y domingos en gris. */
function Calendario({
  orden: o,
  markupDefault,
  meses,
  plazas,
  congelado,
  setMedios,
}: {
  orden: Orden;
  markupDefault: number;
  meses: ReturnType<typeof mesesDeOrden>;
  plazas: string[];
  congelado: boolean;
  setMedios: (m: MedioOrden[]) => void;
}) {
  const [claveMes, setClaveMes] = useState<string | null>(null);
  const i = Math.max(0, meses.findIndex((m) => m.clave === claveMes));
  const mes = meses[i];
  const siguiente = meses[i + 1];
  const [elegido, setElegido] = useState<string>("todas");
  const [patron, setPatron] = useState<{ lv: number | null; sab: number | null; dom: number | null }>({ lv: null, sab: null, dom: null });
  if (!mes) return <p className="text-sm text-zinc-500">Completá las fechas de la campaña para cargar los pases.</p>;

  const aplica = (m: MedioOrden) => elegido === "todas" || m.id === elegido;
  const setPase = (id: string, dia: string, v: number | null) =>
    setMedios(o.medios.map((m) => {
      if (m.id !== id) return m;
      const pases = { ...m.pases };
      if (v) pases[dia] = Math.max(0, Math.round(v));
      else delete pases[dia];
      return { ...m, pases };
    }));
  // Plata del mes que se ve: costo (con la comisión descontada) y venta de cada emisora.
  const plata = (m: MedioOrden) => calcularMedio(m, o.comisionPct, markupDefault, mes.dias);
  const plataMes = o.medios.map(plata).reduce((s, r) => ({ bruto: s.bruto + r.costoBruto, costo: s.costo + r.costoReal, venta: s.venta + r.venta }), { bruto: 0, costo: 0, venta: 0 });
  const fijo = "sticky left-0 z-10 bg-white";
  const total = (dias: string[], m?: MedioOrden) => (m ? [m] : o.medios).reduce((s, x) => s + dias.reduce((a, d) => a + (x.pases[d] ?? 0), 0), 0);

  return (
    <div className="space-y-2">
      <div className="flex flex-wrap items-center gap-1 border-b border-zinc-200">
        <h3 className="mr-3 text-sm font-medium">Pases por día</h3>
        {meses.map((m) => (
          <button
            key={m.clave}
            type="button"
            onClick={() => setClaveMes(m.clave)}
            className={`-mb-px rounded-t-md border px-3 py-1 text-sm ${m.clave === mes.clave ? "border-zinc-200 border-b-white bg-white font-medium" : "border-transparent text-zinc-500 hover:text-zinc-900"}`}
          >
            {m.nombre}
            <span className="ml-1 text-xs text-zinc-400 tabular-nums">{total(m.dias)}</span>
          </button>
        ))}
      </div>
      {!congelado && o.medios.length > 0 && (
        <AyudaLinea texto="Escribí los pases en cada día del calendario. Para ir más rápido, usá la carga rápida y después corregí a mano los días que cambian." />
      )}
      {!congelado && o.medios.length > 0 && (
        <div className="flex flex-wrap items-center gap-2 rounded-md border border-zinc-200 bg-zinc-50 px-3 py-2 text-sm text-zinc-600">
          <span className="text-xs font-semibold uppercase tracking-wide text-zinc-500">Carga rápida</span>
          <div className="w-64">
            <SelectorBuscable
              etiqueta="Emisora para los atajos"
              valor={elegido}
              opciones={[{ valor: "todas", texto: "Todas las emisoras", fija: true }, ...o.medios.map((m) => ({ valor: m.id, texto: [m.radio || "Sin nombre", m.plaza].filter(Boolean).join(" · ") }))]}
              onCambio={(v) => v && setElegido(v)}
            />
          </div>
          <span>L a V</span>
          <CampoNumero valor={patron.lv} etiqueta="Pases de lunes a viernes" className="input w-14 text-center" onCambio={(v) => setPatron({ ...patron, lv: v })} />
          <span>S</span>
          <CampoNumero valor={patron.sab} etiqueta="Pases los sábados" className="input w-14 text-center" onCambio={(v) => setPatron({ ...patron, sab: v })} />
          <span>D</span>
          <CampoNumero valor={patron.dom} etiqueta="Pases los domingos" className="input w-14 text-center" onCambio={(v) => setPatron({ ...patron, dom: v })} />
          <button type="button" className="btn-sec" onClick={() => setMedios(o.medios.map((m) => (aplica(m) ? aplicarPatron(m, mes.dias, patron.lv, patron.sab, patron.dom) : m)))}>
            Llenar {mes.nombre.toLowerCase()}
          </button>
          {siguiente && (
            <>
            <span className="mx-1 h-6 w-px bg-zinc-300" aria-hidden />
            <button type="button" className="btn-sec" title="Copia cada día de la semana: si el último lunes tuvo 5 pases, todos los lunes del mes siguiente quedan con 5." onClick={() => { setMedios(o.medios.map((m) => (aplica(m) ? copiarMes(m, mes.dias, siguiente.dias) : m))); setClaveMes(siguiente.clave); }}>
              Copiar {mes.nombre.toLowerCase()} a {siguiente.nombre.toLowerCase()}
            </button>
            </>
          )}
        </div>
      )}
      <div className="-mx-3 overflow-x-auto px-3">
        <table className="border-collapse text-xs">
          <thead>
            <tr>
              <th className={`min-w-36 border border-zinc-200 px-2 py-1 text-left font-medium text-zinc-500 ${fijo}`}>Emisora</th>
              {mes.dias.map((d) => (
                <th key={d} className={`w-7 min-w-7 border border-zinc-200 py-0.5 text-center font-medium leading-tight ${esFinde(d) ? "bg-zinc-200 text-zinc-600" : "text-zinc-500"}`}>
                  {DIAS_SEMANA[diaSemana(d)]}<br />{Number(d.slice(8, 10))}
                </th>
              ))}
              <th className="min-w-12 border border-zinc-200 px-2 py-1 text-right font-medium text-zinc-500">Pases</th>
              <th className="min-w-14 border border-zinc-200 px-2 py-1 text-right font-medium text-zinc-500" title="Pases × duración del spot">Total seg.</th>
              <th className="border border-zinc-200 px-2 py-1 text-right font-medium text-zinc-500" title="Costo del medio por segundo (sin la comisión de agencia, como el Excel)">Costo x seg.</th>
              <th className="border border-zinc-200 bg-zinc-50 px-2 py-1 text-right font-medium text-zinc-500">Costo {mes.nombre.toLowerCase()}</th>
              <th className="border border-zinc-200 bg-zinc-50 px-2 py-1 text-right font-medium text-emerald-700">Venta {mes.nombre.toLowerCase()}</th>
            </tr>
          </thead>
          <tbody>
            {plazas.map((plaza) => (
              <Fragment key={plaza || "sin-provincia"}>
                {plazas.length > 1 && (
                  <tr><td colSpan={mes.dias.length + 6} className="border border-zinc-200 bg-zinc-50 px-2 py-0.5 font-semibold">{plaza || "Sin provincia"}</td></tr>
                )}
                {gruposDeOrden(o.medios).find((g) => g.plaza === plaza)!.proveedores.flatMap((x) => x.medios).map((m) => (
                  <tr key={m.id} className={elegido === m.id ? "bg-sky-50" : ""}>
                    <td className={`cursor-pointer border border-zinc-200 px-2 py-0.5 ${fijo} ${elegido === m.id ? "!bg-sky-50" : ""}`} title="Elegir para los atajos" onClick={() => setElegido(m.id)}>{m.radio || <span className="text-zinc-400">Sin nombre</span>}</td>
                    {mes.dias.map((d) => (
                      <td key={d} className={`border border-zinc-200 p-0 ${esFinde(d) ? "bg-zinc-200" : ""}`}>
                        <input
                          type="text"
                          inputMode="numeric"
                          aria-label={`Pases de ${m.radio || "la emisora"} el ${Number(d.slice(8, 10))}`}
                          className="h-6 w-7 rounded-sm bg-transparent text-center font-semibold tabular-nums outline-none enabled:hover:bg-white enabled:hover:ring-1 enabled:hover:ring-sky-300 focus:bg-white focus:ring-2 focus:ring-sky-500 disabled:text-zinc-700"
                          disabled={congelado}
                          value={m.pases[d] ?? ""}
                          onChange={(e) => {
                            const t = e.target.value.replace(/\D/g, "").slice(0, 3);
                            setPase(m.id, d, t ? Number(t) : null);
                          }}
                        />
                      </td>
                    ))}
                    <td className="border border-zinc-200 px-2 py-0.5 text-right font-semibold tabular-nums">{total(mes.dias, m)}</td>
                    <td className="border border-zinc-200 px-2 py-0.5 text-right tabular-nums">{decimal(plata(m).segundos)}</td>
                    <td className="whitespace-nowrap border border-zinc-200 px-2 py-0.5 text-right tabular-nums">{pesos(plata(m).costoSeg)}</td>
                    <td className="whitespace-nowrap border border-zinc-200 bg-zinc-50 px-2 py-0.5 text-right tabular-nums">{pesos(plata(m).costoBruto)}</td>
                    <td className="whitespace-nowrap border border-zinc-200 bg-zinc-50 px-2 py-0.5 text-right font-medium tabular-nums text-emerald-700">{pesos(plata(m).venta)}</td>
                  </tr>
                ))}
              </Fragment>
            ))}
            <tr>
              <td className={`border border-zinc-200 px-2 py-0.5 font-semibold ${fijo}`}>Total</td>
              {mes.dias.map((d) => {
                const v = o.medios.reduce((s, m) => s + (m.pases[d] ?? 0), 0);
                return <td key={d} className={`border border-zinc-200 text-center font-semibold tabular-nums ${esFinde(d) ? "bg-zinc-200" : ""}`}>{v || ""}</td>;
              })}
              <td className="border border-zinc-200 px-2 py-0.5 text-right font-bold tabular-nums">{total(mes.dias)}</td>
              <td className="border border-zinc-200 px-2 py-0.5 text-right font-bold tabular-nums">{decimal(o.medios.reduce((t, m) => t + plata(m).segundos, 0))}</td>
              <td className="border border-zinc-200" />
              <td className="whitespace-nowrap border border-zinc-200 bg-zinc-100 px-2 py-0.5 text-right font-bold tabular-nums">{pesos(plataMes.bruto)}</td>
              <td className="whitespace-nowrap border border-zinc-200 bg-zinc-100 px-2 py-0.5 text-right font-bold tabular-nums text-emerald-700">{pesos(plataMes.venta)}</td>
            </tr>
            {/* Como el Excel: debajo del total, la comisión de agencia que se descuenta y el neto (nuestro costo). */}
            {!!o.comisionPct && (
              <>
                <tr>
                  <td colSpan={mes.dias.length + 4} className="border border-zinc-200 px-2 py-0.5 text-right text-zinc-600">Comisión de agencia ({decimal(o.comisionPct)} %)</td>
                  <td className="whitespace-nowrap border border-zinc-200 bg-zinc-50 px-2 py-0.5 text-right tabular-nums text-red-700">−{pesos(plataMes.bruto - plataMes.costo)}</td>
                  <td className="border border-zinc-200" />
                </tr>
                <tr>
                  <td colSpan={mes.dias.length + 4} className="border border-zinc-200 px-2 py-0.5 text-right font-semibold">Neto (nuestro costo)</td>
                  <td className="whitespace-nowrap border border-zinc-200 bg-zinc-100 px-2 py-0.5 text-right font-bold tabular-nums">{pesos(plataMes.costo)}</td>
                  <td className="border border-zinc-200" />
                </tr>
              </>
            )}
          </tbody>
        </table>
      </div>
    </div>
  );
}

function Celda({ pases, venta, fuerte }: { pases: number; venta: number; fuerte?: boolean }) {
  return (
    <td className={`whitespace-nowrap border-b border-zinc-100 px-3 py-1.5 text-right tabular-nums ${fuerte ? "font-semibold" : ""}`}>
      {decimal(pases)} <span className="text-xs font-normal text-zinc-500">pases</span>
      <span className="block text-emerald-700">{pesos(venta)}</span>
    </td>
  );
}

/** Cada emisora con sus pases y su venta de cada mes (sin ir pestaña por pestaña), y el total de cada mes. */
function ResumenPorMes({ orden: o, markupDefault }: { orden: Orden; markupDefault: number }) {
  const r = resumenPorMes(o, markupDefault);
  const orden = gruposDeOrden(o.medios).flatMap((g) => g.proveedores.flatMap((x) => x.medios.map((m) => m.id)));
  const filas = [...r.filas].sort((a, b) => orden.indexOf(a.medio.id) - orden.indexOf(b.medio.id));
  const total = { pases: r.totalMes.reduce((s, x) => s + x.pases, 0), venta: r.totalMes.reduce((s, x) => s + x.venta, 0) };
  return (
    <div className="space-y-1">
      <h3 className="text-sm font-medium">Resumen por mes</h3>
      <div className="-mx-3 overflow-x-auto px-3">
        <table className="text-sm">
          <thead>
            <tr>
              <th className="th">Emisora</th>
              {r.meses.map((m) => <th key={m.clave} className="th text-right">{m.nombre.slice(0, 3)}</th>)}
              <th className="th text-right">Total</th>
            </tr>
          </thead>
          <tbody>
            {filas.map((f) => {
              const t = { pases: f.meses.reduce((s, x) => s + x.pases, 0), venta: f.meses.reduce((s, x) => s + x.venta, 0) };
              return (
                <tr key={f.medio.id}>
                  <td className="border-b border-zinc-100 px-3 py-1.5">
                    <span className="font-medium">{f.medio.radio || <span className="text-zinc-400">Sin nombre</span>}</span>
                    <span className="block text-xs text-zinc-500">{[f.medio.proveedor, f.medio.plaza].filter((x) => x?.trim()).join(" · ")}</span>
                  </td>
                  {f.meses.map((x, i) => <Celda key={i} {...x} />)}
                  <Celda {...t} fuerte />
                </tr>
              );
            })}
            <tr className="border-t-2 border-zinc-200">
              <td className="px-3 py-1.5 font-semibold">Total</td>
              {r.totalMes.map((x, i) => <Celda key={i} {...x} fuerte />)}
              <Celda {...total} fuerte />
            </tr>
          </tbody>
        </table>
      </div>
    </div>
  );
}

function Fila({ label, valor, fuerte, clase = "" }: { label: string; valor: string; fuerte?: boolean; clase?: string }) {
  return (
    <div className={`flex justify-between gap-2 text-[13px] ${fuerte ? "font-semibold" : ""}`}>
      <span>{label}</span>
      <span className={`whitespace-nowrap tabular-nums ${clase}`}>{valor}</span>
    </div>
  );
}
