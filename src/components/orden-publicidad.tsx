"use client";

import { Fragment, useEffect, useState } from "react";
import type { LineaInput } from "@/app/actions";
import type { Catalogo } from "@/lib/servicios/datos";
import { resumenPresupuesto } from "@/lib/presupuesto-calc";
import {
  DIAS_SEMANA,
  aplicarPatron,
  calcularMedio,
  copiarMes,
  diaSemana,
  diasDeLaOrden,
  esFinde,
  lineaDeOrden,
  mesesDeOrden,
  totalesOrden,
  type MedioOrden,
  type Orden,
} from "@/lib/orden-publicidad";
import { crearExcelOrden } from "@/lib/orden-excel";
import { descargarBytes } from "@/lib/excel";
import { aLinea } from "@/lib/lineas";
import { decimal, pesos, porcentaje } from "@/lib/formato";
import { CampoNumero } from "@/components/campo-numero";
import { CampoPesos } from "@/components/campo-pesos";

const nuevoMedio = (plaza: string, base?: MedioOrden): MedioOrden => ({
  id: crypto.randomUUID(),
  plaza,
  proveedor: base?.proveedor ?? null,
  radio: "",
  horario: base?.horario ?? "",
  duracion: base?.duracion ?? null,
  costoSeg: null,
  markup: null,
  ventaSegManual: null,
  pases: {},
});

/** Markup como porcentaje sobre el costo: × 1,4 → "40 %". */
const markupPct = (m: number) => porcentaje(Math.round((m - 1) * 10000) / 100);
const nombrePlaza = (m: MedioOrden) => m.plaza.trim();

/**
 * Orden de publicidad (Proyectos especiales → Plan de medios): medios por plaza, pases por día y resumen.
 * Es una línea del presupuesto: cada cambio actualiza su costo (con la comisión de agencia) y su venta.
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
}: {
  linea: LineaInput;
  orden: Orden;
  params: Catalogo["parametros"];
  marca: string | null;
  congelado: boolean;
  proveedores: string[];
  setLinea: (id: string, c: Partial<LineaInput>) => void;
  quitar: (id: string) => void;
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
  const plazas = [...new Set(o.medios.map(nombrePlaza))];
  const t = totalesOrden(o, markupDefault);
  const res = resumenPresupuesto([{ ...aLinea(linea), ...{ cotizacionTotal: esperado.cotizacion_total, markup: esperado.markup } }], [], { ...params, markupTramo: null });
  const listaProv = `prov-orden-${linea.id}`;

  const archivo = (sufijo: string) => `Orden de publicidad${o.campana.trim() ? ` - ${o.campana.trim()}` : ""} - ${sufijo}`.replace(/[\\/:*?"<>|]/g, "-");
  const descargarCliente = () => descargarBytes(archivo("cliente"), crearExcelOrden(o, "cliente", { marca, markupDefault }));
  const descargarProveedor = () => descargarBytes(archivo("proveedor"), crearExcelOrden(o, "proveedor", { marca, markupDefault }));

  const renombrarPlaza = (vieja: string, nueva: string) => cambiar({ medios: o.medios.map((m) => (nombrePlaza(m) === vieja ? { ...m, plaza: nueva } : m)) });
  const agregarMedio = (plaza: string) => {
    const delGrupo = o.medios.filter((m) => nombrePlaza(m) === plaza);
    const nuevo = nuevoMedio(plaza, delGrupo[delGrupo.length - 1]);
    // Va al final de su plaza.
    const i = o.medios.map(nombrePlaza).lastIndexOf(plaza);
    const medios = [...o.medios];
    medios.splice(i < 0 ? medios.length : i + 1, 0, nuevo);
    cambiar({ medios });
  };

  return (
    <div className="space-y-4 rounded-md border border-zinc-200 p-3">
      <fieldset disabled={congelado} className="min-w-0 space-y-3">
        <div className="flex flex-wrap items-end gap-3">
          <label className="flex flex-col text-sm">Campaña
            <input className="input mt-1 w-64" value={o.campana} placeholder="Ej. Septiembre / Oct 2026" onChange={(e) => cambiar({ campana: e.target.value })} />
          </label>
          <label className="flex flex-col text-sm">Desde
            <input type="date" className="input mt-1" value={o.desde} onChange={(e) => e.target.value && cambiar({ desde: e.target.value })} />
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

        <h3 className="text-sm font-medium">Medios</h3>
        <datalist id={listaProv}>{proveedores.map((x) => <option key={x} value={x} />)}</datalist>
        <div className="-mx-3 overflow-x-auto px-3">
          <table className="w-full min-w-[960px]">
            <thead>
              <tr>
                <th className="w-6" />
                <th className="th">Proveedor</th>
                <th className="th">Radio / programa</th>
                <th className="th">Horario</th>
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
              {plazas.map((plaza) => (
                <Fragment key={plaza || "sin-plaza"}>
                  <tr className="bg-zinc-50">
                    <td colSpan={11} className="td">
                      <input
                        className="input w-56 font-semibold"
                        aria-label="Plaza"
                        placeholder="Nombre de la plaza"
                        defaultValue={plaza}
                        key={plaza}
                        onBlur={(e) => e.target.value.trim() !== plaza && renombrarPlaza(plaza, e.target.value.trim())}
                      />
                    </td>
                  </tr>
                  {o.medios.filter((m) => nombrePlaza(m) === plaza).map((m) => {
                    const r = calcularMedio(m, o.comisionPct, markupDefault, dias);
                    return (
                      <tr key={m.id}>
                        <td className="td w-6 pr-0">
                          {!congelado && (
                            <button type="button" className="text-zinc-400 hover:text-red-700" aria-label="Quitar medio" title="Quitar" onClick={() => cambiar({ medios: o.medios.filter((x) => x.id !== m.id) })}>✕</button>
                          )}
                        </td>
                        <td className="td"><input className="input w-40" list={listaProv} aria-label="Proveedor" value={m.proveedor ?? ""} onChange={(e) => setMedio(m.id, { proveedor: e.target.value || null })} /></td>
                        <td className="td"><input className="input w-24" aria-label="Radio / programa" value={m.radio} onChange={(e) => setMedio(m.id, { radio: e.target.value })} /></td>
                        <td className="td"><input className="input w-24" aria-label="Horario" value={m.horario} placeholder="Rotativos" onChange={(e) => setMedio(m.id, { horario: e.target.value })} /></td>
                        <td className="td"><CampoNumero valor={m.duracion} etiqueta="Duración en segundos" className="input w-14 text-right" onCambio={(v) => setMedio(m.id, { duracion: v })} /></td>
                        <td className="td"><CampoPesos valor={m.costoSeg} etiqueta="Costo por segundo" className="input w-24 text-right" onCambio={(v) => setMedio(m.id, { costoSeg: v })} /></td>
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
                        <td className="td whitespace-nowrap text-right tabular-nums" title={o.comisionPct ? `${pesos(r.costoBruto)} de la radio menos ${decimal(o.comisionPct)} % de comisión` : undefined}>{pesos(r.costoReal)}</td>
                        <td className="td whitespace-nowrap text-right tabular-nums">{pesos(r.venta)}</td>
                      </tr>
                    );
                  })}
                  {!congelado && (
                    <tr>
                      <td />
                      <td colSpan={10} className="td">
                        <button type="button" className="btn-sec" onClick={() => agregarMedio(plaza)}>+ Radio{plaza ? ` en ${plaza}` : ""}</button>
                      </td>
                    </tr>
                  )}
                </Fragment>
              ))}
            </tbody>
          </table>
        </div>
        {!congelado && (
          <button type="button" className="btn-sec" onClick={() => cambiar({ medios: [...o.medios, nuevoMedio(plazas.includes("") ? "Nueva plaza" : "")] })}>
            + {plazas.length ? "Otra plaza" : "Plaza"}
          </button>
        )}
        <p className="text-xs text-zinc-500">
          El markup arranca en {markupPct(markupDefault)} y se puede cambiar en cada radio. Costo = costo de la radio menos la comisión de agencia. Si escribís la venta por segundo a mano queda en ámbar; con ↺ vuelve al calculado.
        </p>
      </fieldset>

      {/* Abajo: pases por día y, al costado, el resumen de la orden. */}
      <div className="flex flex-wrap items-start gap-4">
        <div className="min-w-0 flex-[1_1_640px]">
          <Calendario orden={o} meses={meses} congelado={congelado} plazas={plazas} setMedios={(medios) => cambiar({ medios })} />
        </div>
        {/* Resumen: mismo formato que el del presupuesto. */}
        <div className="w-full space-y-1 rounded-md border border-zinc-200 p-3 sm:w-[300px] sm:flex-none">
          <h3 className="text-sm font-medium">Resumen de la orden</h3>
          <div className="mb-2 rounded-md bg-emerald-600 px-3 py-2 text-white shadow-sm">
            <p className="text-[11px] font-semibold uppercase tracking-wide text-emerald-100">Precio de venta al cliente</p>
            <p className="text-2xl font-bold leading-tight tabular-nums">{pesos(t.venta)}</p>
            <p className="text-[11px] text-emerald-100">
              Neto, sin IVA · Con IVA ({decimal(params.ivaPct)} %): <b className="tabular-nums text-white">{pesos(conIva(t.venta, params.ivaPct))}</b>
            </p>
          </div>
          <div className="mb-1 flex items-baseline justify-between gap-2 rounded-md border border-zinc-300 bg-zinc-100 px-3 py-1.5">
            <span className="text-[11px] font-semibold uppercase tracking-wide text-zinc-600">Costo total</span>
            <span className="text-lg font-bold tabular-nums text-zinc-900">{pesos(t.costoReal)}</span>
          </div>
          <Fila label={`Impuestos s/venta (${decimal(params.impuestosPct)} %)`} valor={pesos(res.impuestos)} />
          <Fila label="Contribución" valor={pesos(res.contribucion)} fuerte />
          <Fila label="Margen de contribución" valor={porcentaje(res.margenPct)} clase={t.venta > 0 && res.margenPct < params.margenMinimoPct ? "text-red-700" : ""} />
          <Fila label="Markup promedio" valor={markupPct(res.markupPromedio)} />
          <div className="mt-1 flex items-center justify-between gap-2 border-t border-zinc-100 pt-2 text-[13px]">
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
          <div className="flex flex-col gap-1.5 pt-2">
            <button type="button" className="btn" onClick={descargarCliente} disabled={!o.medios.length}>⬇ Descarga cliente</button>
            <button type="button" className="btn-sec" onClick={descargarProveedor} disabled={!o.medios.length}>⬇ Descarga proveedor</button>
            <p className="text-xs text-zinc-500">Los dos con la orden completa. El del proveedor va a costo, con la comisión de agencia.</p>
          </div>
        </div>
      </div>
    </div>
  );
}

/** Pases por día, un mes a la vez (pestañas). Sábados y domingos en gris. */
function Calendario({
  orden: o,
  meses,
  plazas,
  congelado,
  setMedios,
}: {
  orden: Orden;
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
        <div className="flex flex-wrap items-center gap-2 text-sm text-zinc-600">
          <select className="input w-auto" aria-label="Radio para los atajos" value={elegido} onChange={(e) => setElegido(e.target.value)}>
            <option value="todas">Todas las radios</option>
            {o.medios.map((m) => <option key={m.id} value={m.id}>{[m.radio || "Sin nombre", m.plaza].filter(Boolean).join(" · ")}</option>)}
          </select>
          <span>L a V</span>
          <CampoNumero valor={patron.lv} etiqueta="Pases de lunes a viernes" className="input w-14 text-center" onCambio={(v) => setPatron({ ...patron, lv: v })} />
          <span>S</span>
          <CampoNumero valor={patron.sab} etiqueta="Pases los sábados" className="input w-14 text-center" onCambio={(v) => setPatron({ ...patron, sab: v })} />
          <span>D</span>
          <CampoNumero valor={patron.dom} etiqueta="Pases los domingos" className="input w-14 text-center" onCambio={(v) => setPatron({ ...patron, dom: v })} />
          <button type="button" className="btn-sec" onClick={() => setMedios(o.medios.map((m) => (aplica(m) ? aplicarPatron(m, mes.dias, patron.lv, patron.sab, patron.dom) : m)))}>
            Aplicar a {mes.nombre.toLowerCase()}
          </button>
          {siguiente && (
            <button type="button" className="btn-sec" onClick={() => { setMedios(o.medios.map((m) => (aplica(m) ? copiarMes(m, mes.dias, siguiente.dias) : m))); setClaveMes(siguiente.clave); }}>
              Copiar a {siguiente.nombre.toLowerCase()}
            </button>
          )}
        </div>
      )}
      <div className="-mx-3 overflow-x-auto px-3">
        <table className="border-collapse text-xs">
          <thead>
            <tr>
              <th className="min-w-36 border border-zinc-200 px-2 py-1 text-left font-medium text-zinc-500">Radio</th>
              {mes.dias.map((d) => (
                <th key={d} className={`w-7 min-w-7 border border-zinc-200 py-0.5 text-center font-medium leading-tight ${esFinde(d) ? "bg-zinc-200 text-zinc-600" : "text-zinc-500"}`}>
                  {DIAS_SEMANA[diaSemana(d)]}<br />{Number(d.slice(8, 10))}
                </th>
              ))}
              <th className="min-w-12 border border-zinc-200 px-2 py-1 text-right font-medium text-zinc-500">Total</th>
            </tr>
          </thead>
          <tbody>
            {plazas.map((plaza) => (
              <Fragment key={plaza || "sin-plaza"}>
                {plazas.length > 1 && (
                  <tr><td colSpan={mes.dias.length + 2} className="border border-zinc-200 bg-zinc-50 px-2 py-0.5 font-semibold">{plaza || "Sin plaza"}</td></tr>
                )}
                {o.medios.filter((m) => nombrePlaza(m) === plaza).map((m) => (
                  <tr key={m.id} className={elegido === m.id ? "bg-sky-50" : ""}>
                    <td className="cursor-pointer border border-zinc-200 px-2 py-0.5" title="Elegir para los atajos" onClick={() => setElegido(m.id)}>{m.radio || <span className="text-zinc-400">Sin nombre</span>}</td>
                    {mes.dias.map((d) => (
                      <td key={d} className={`border border-zinc-200 p-0 ${esFinde(d) ? "bg-zinc-200" : ""}`}>
                        <input
                          type="text"
                          inputMode="numeric"
                          aria-label={`Pases de ${m.radio || "la radio"} el ${Number(d.slice(8, 10))}`}
                          className="h-6 w-7 bg-transparent text-center font-semibold tabular-nums outline-none focus:bg-sky-100 disabled:text-zinc-700"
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
                  </tr>
                ))}
              </Fragment>
            ))}
            <tr>
              <td className="border border-zinc-200 px-2 py-0.5 font-semibold">Total</td>
              {mes.dias.map((d) => {
                const v = o.medios.reduce((s, m) => s + (m.pases[d] ?? 0), 0);
                return <td key={d} className={`border border-zinc-200 text-center font-semibold tabular-nums ${esFinde(d) ? "bg-zinc-200" : ""}`}>{v || ""}</td>;
              })}
              <td className="border border-zinc-200 px-2 py-0.5 text-right font-bold tabular-nums">{total(mes.dias)}</td>
            </tr>
          </tbody>
        </table>
      </div>
      {!o.medios.length && <p className="text-sm text-zinc-500">Agregá una plaza y sus radios para cargar los pases.</p>}
    </div>
  );
}

/** Igual que en el resumen del presupuesto: IVA redondeado a centavos sobre el subtotal. */
const conIva = (neto: number, ivaPct: number) => {
  const subtotal = Math.round(neto * 100) / 100;
  return subtotal + Math.round(subtotal * ivaPct) / 100;
};

function Fila({ label, valor, fuerte, clase = "" }: { label: string; valor: string; fuerte?: boolean; clase?: string }) {
  return (
    <div className={`flex justify-between gap-2 text-[13px] ${fuerte ? "font-semibold" : ""}`}>
      <span>{label}</span>
      <span className={`whitespace-nowrap tabular-nums ${clase}`}>{valor}</span>
    </div>
  );
}
