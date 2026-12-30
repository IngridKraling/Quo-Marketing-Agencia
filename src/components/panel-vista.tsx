"use client";

import { SelectorBuscable } from "@/components/selector-buscable";
import { Ayuda } from "@/components/ayuda";
import { colorDeArea } from "@/lib/colores-area";
import Link from "next/link";
import { useRouter, useSearchParams } from "next/navigation";
import { Fragment, useEffect, useMemo, useState } from "react";
import { DIAS_SIN_RESPUESTA, decimal, pesos } from "@/lib/formato";
import { alfabetico } from "@/lib/opciones";
import { redondear } from "@/lib/presupuesto-calc";
import { calcularPanel2, type Panel2 } from "@/lib/panel2";
import { BASES, PRIMER_MES, calcularPanel, gastosDelMes, gastosPorCuenta, nombreMes, sumarMeses, ultimosMeses, variacion, ventasPorMes, type Base, type Panel, type PanelFactura, type PanelGasto, type PanelPpto } from "@/lib/panel";

type Area = { id: string; nombre: string; color?: string | null; activo?: boolean };

/** El color de cada área (se elige en Configuración), igual en todas las pestañas y en las etiquetas. */
const colorDe = colorDeArea;

/** Link con los filtros del panel (área y cliente) más los que se pasen. */
function enlace(ruta: string, filtros: Record<string, string | undefined>) {
  const q = new URLSearchParams(Object.entries(filtros).filter((e): e is [string, string] => !!e[1]));
  return q.size ? `${ruta}?${q}` : ruta;
}

const porcentaje = (n: number | null) => (n == null ? "—" : `${decimal(n)} %`);
/** "6,8 M" o, para montos chicos (gastos, resultado de Agencia), "150 mil". */
const millones = (n: number) => (Math.abs(n) >= 1e6 ? `${decimal(Math.round((n / 1e6) * 10) / 10)} M` : `${decimal(Math.round(n / 1e3))} mil`);

/** Panel: números del mes por área, con la base de ventas elegida (facturación, aprobación o ejecución). */
export function PanelVista({
  pptos,
  facturas,
  areas,
  hoy,
  gastos = [],
}: {
  pptos: PanelPpto[];
  facturas: PanelFactura[];
  areas: Area[];
  hoy: string;
  gastos?: PanelGasto[];
}) {
  // Del mes actual hacia atrás, hasta enero 2026 (antes no hay datos).
  const meses = useMemo(() => {
    const lista = [hoy.slice(0, 7)];
    while (lista.at(-1)! > PRIMER_MES) lista.push(sumarMeses(lista.at(-1)!, -1));
    return lista;
  }, [hoy]);
  // Lo elegido queda en la URL (?mes=…&area=…&cliente=…&base=…): así "Volver al panel" vuelve al mismo lugar.
  const params = useSearchParams();
  const desdeUrl = () => ({
    mes: meses.includes(params.get("mes") ?? "") ? params.get("mes")! : meses[0],
    cliente: params.get("cliente") ?? "",
    area: params.get("area") ?? "",
    base: (params.get("base") ?? "") in BASES ? (params.get("base") as Base) : "fac",
    comparar: params.get("comparar") === "1",
  });
  const [mes, setMes] = useState(() => desdeUrl().mes);
  const [cliente, setCliente] = useState(() => desdeUrl().cliente);
  const [area, setArea] = useState(() => desdeUrl().area); // "" = todas
  const [base, setBase] = useState<Base>(() => desdeUrl().base);
  const [comparar, setComparar] = useState(() => desdeUrl().comparar);
  const consulta = new URLSearchParams(
    Object.entries({ mes: mes === meses[0] ? "" : mes, area, cliente, base: base === "fac" ? "" : base, comparar: comparar ? "1" : "" }).filter((e) => !!e[1]),
  ).toString();
  // Si se vuelve con otra URL (la pantalla queda en memoria), se toma lo que dice la URL.
  const [url, setUrl] = useState(params.toString());
  if (url !== params.toString()) {
    setUrl(params.toString());
    if (params.toString() !== consulta) {
      const d = desdeUrl();
      setMes(d.mes);
      setCliente(d.cliente);
      setArea(d.area);
      setBase(d.base);
      setComparar(d.comparar);
    }
  }
  useEffect(() => {
    const nueva = consulta ? `/panel?${consulta}` : "/panel";
    try {
      if (location.pathname + location.search !== nueva) history.replaceState(history.state, "", nueva);
    } catch {}
  }, [consulta]);

  const clientes = useMemo(() => [...new Set(pptos.map((p) => p.cliente).filter((c): c is string => !!c))].sort(alfabetico), [pptos]);
  // Solo las áreas que tienen presupuestos (y Agencia si tiene gastos generales).
  const agenciaId = areas.find(esAgencia)?.id ?? null;
  const areasUsadas = useMemo(
    () => areas.filter((a) => pptos.some((p) => p.areaId === a.id) || (a.id === agenciaId && gastos.length > 0)),
    [areas, pptos, agenciaId, gastos.length],
  );
  // Qué muestra el gráfico: lo vendido, la contribución real o el resultado (contribución − gastos de Agencia).
  const [ver, setVer] = useState<"venta" | "contribucion" | "resultado">("venta");
  // Los gastos generales de Agencia se restan en "Todas las áreas" y en Agencia (no si se mira un cliente).
  const conGastos = !cliente && (!area || area === agenciaId);
  const gastosMes = conGastos ? gastosDelMes(gastos, mes) : 0;
  const delCliente = useMemo(() => pptos.filter((p) => !cliente || p.cliente === cliente), [pptos, cliente]);
  const panel = useMemo(
    () => calcularPanel(delCliente.filter((p) => !area || p.areaId === area), facturas, base, mes, hoy),
    [delCliente, facturas, base, mes, hoy, area],
  );
  const panel2 = useMemo(() => calcularPanel2(delCliente.filter((p) => !area || p.areaId === area), facturas, mes), [delCliente, facturas, mes, area]);
  const porArea = useMemo(
    () => (area ? [] : areasUsadas.map((a) => ({ a, panel: calcularPanel(delCliente.filter((p) => p.areaId === a.id), facturas, base, mes, hoy) }))),
    [area, areasUsadas, delCliente, facturas, base, mes, hoy],
  );
  // Tarjetas por área: todas las áreas activas (y las que tienen presupuestos), aunque estén en cero.
  // "Agencia" (lo que no entra en ninguna otra área) va al final.
  const tarjetasArea = useMemo(
    () =>
      area
        ? []
        : areas
            .filter((a) => a.activo !== false || areasUsadas.includes(a))
            .sort((x, y) => Number(esAgencia(x)) - Number(esAgencia(y)))
            .map((a) => porArea.find((x) => x.a.id === a.id) ?? { a, panel: calcularPanel([], facturas, base, mes, hoy) }),
    [area, areas, areasUsadas, porArea, facturas, base, mes, hoy],
  );
  // Comparar con el año anterior: el mismo mes (y los mismos meses del gráfico) doce meses antes.
  const mesAnt = sumarMeses(mes, -12);
  const delFiltro = useMemo(() => delCliente.filter((p) => !area || p.areaId === area), [delCliente, area]);
  const anterior = useMemo(() => {
    if (!comparar) return null;
    const meses12 = panel.serie.map((x) => sumarMeses(x.mes, -12));
    return {
      venta: ventasPorMes(delFiltro, facturas, base, [mesAnt])[0],
      serie: ventasPorMes(delFiltro, facturas, base, meses12),
      porArea: new Map(areasUsadas.map((a) => [a.id, ventasPorMes(delCliente.filter((p) => p.areaId === a.id), facturas, base, [mesAnt])[0]])),
    };
  }, [comparar, panel.serie, delFiltro, delCliente, areasUsadas, facturas, base, mesAnt]);
  const b = BASES[base];
  const nombreArea = area ? areas.find((a) => a.id === area)?.nombre : "Todas las áreas";

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-end justify-between gap-3">
        <h1 className="text-xl font-semibold">Panel</h1>
        <div className="flex flex-wrap items-end gap-3">
          <label className="text-xs text-zinc-500">
            Mes
            <div className="mt-1 w-36 text-sm text-zinc-900">
              <SelectorBuscable etiqueta="Mes" ordenar={false} valor={mes} opciones={meses.map((m) => ({ valor: m, texto: nombreMes(m) }))} onCambio={(v) => v && setMes(v)} />
            </div>
          </label>
          <label className="text-xs text-zinc-500">
            Cliente
            <div className="mt-1 w-48 text-sm text-zinc-900">
              <SelectorBuscable etiqueta="Cliente" valor={cliente} opciones={[{ valor: "", texto: "Todos" }, ...clientes.map((c) => ({ valor: c, texto: c }))]} onCambio={(v) => setCliente(v ?? "")} />
            </div>
          </label>
          <div className="text-xs text-zinc-500">
            <span className="inline-flex items-center gap-1">Contar ventas por <Ayuda texto={b.explicacion} /></span>
            <div className="mt-1 flex overflow-hidden rounded-md border border-zinc-300" role="group" aria-label="Contar ventas por">
              {(Object.keys(BASES) as Base[]).map((k) => (
                <button
                  key={k}
                  type="button"
                  aria-pressed={base === k}
                  onClick={() => setBase(k)}
                  className={`border-zinc-300 px-3 py-1.5 text-sm [&+&]:border-l ${base === k ? "bg-zinc-900 font-medium text-white" : "bg-white text-zinc-700 hover:bg-zinc-50"}`}
                >
                  {BASES[k].boton}
                </button>
              ))}
            </div>
          </div>
          <label className="flex cursor-pointer items-center gap-2 rounded-md border border-zinc-300 bg-white px-3 py-1.5 text-sm text-zinc-700 hover:bg-zinc-50 has-[:checked]:border-zinc-900 has-[:checked]:bg-zinc-900 has-[:checked]:text-white">
            <input type="checkbox" className="size-3.5 accent-white" checked={comparar} onChange={(e) => setComparar(e.target.checked)} />
            Comparar con el año anterior
          </label>
        </div>
      </div>

      <nav className="flex flex-wrap gap-1.5" role="tablist" aria-label="Área">
        {[{ id: "", nombre: "Todas las áreas" }, ...areasUsadas].map((a) => (
          <button
            key={a.id}
            type="button"
            role="tab"
            aria-selected={area === a.id}
            onClick={() => setArea(a.id)}
            className={`flex items-center gap-2 rounded-full border px-3.5 py-1.5 text-sm ${area === a.id ? "border-quo-500 bg-quo-500 font-semibold text-white" : "border-zinc-200 bg-white text-zinc-600 hover:border-zinc-400 hover:text-zinc-900"}`}
          >
            {a.id && <span className="inline-block size-2 rounded-full ring-1 ring-white/70" style={{ background: colorDe(areas, a.id) }} aria-hidden />}
            {a.nombre}
          </button>
        ))}
      </nav>

      <Numeros panel={panel} anterior={anterior ? { venta: anterior.venta, mes: mesAnt } : null} titulo={b.titulo} mes={mes} base={base} filtros={{ area: area ? nombreArea : undefined, cliente: cliente || undefined, volver: consulta ? `/panel?${consulta}` : "/panel" }} />

      <Rentabilidad panel={panel} mes={mes} gastos={conGastos ? gastosMes : null} agencia={area !== "" && area === agenciaId} />

      {!area && tarjetasArea.length > 1 && (
        <section className="card overflow-x-auto">
          <h2 className="mb-2 text-xs font-semibold uppercase tracking-wide text-zinc-500">Por área · {nombreMes(mes)}</h2>
          <table className="w-full">
            <thead>
              <tr>
                <th className="th">Área</th>
                <th className="th text-right">{b.titulo}</th>
                <th className="th text-right">Por facturar</th>
                <th className="th text-right">Sin cobrar</th>
                <th className="th text-right">Sin respuesta</th>
                <th className="th text-right">Contribución</th>
                <th className="th text-right">Margen real</th>
                <th className="th" />
              </tr>
            </thead>
            <tbody>
              {tarjetasArea.map(({ a, panel: pa }) => {
                const gastosA = a.id === agenciaId && !cliente ? gastosDelMes(gastos, mes) : 0;
                const cero = !pa.venta && !pa.aFacturar && !pa.aCobrar && !pa.sinRespuesta && !gastosA;
                const bajo = !!pa.venta && (pa.contribucionReal < 0 || (pa.margenRealPct ?? 0) < MARGEN_BAJO * 100);
                const monto = (n: number) => (n ? pesos(n) : "—");
                return (
                  <tr key={a.id} className={cero ? "text-zinc-400" : ""}>
                    <td className="td">
                      <button type="button" className="flex items-center gap-2 font-semibold hover:underline" onClick={() => { setArea(a.id); scrollTo(0, 0); }}>
                        <span className="inline-block size-2.5 rounded-full" style={{ background: colorDe(areas, a.id) }} aria-hidden />
                        {a.nombre}
                      </button>
                    </td>
                    <td className="td whitespace-nowrap text-right font-semibold tabular-nums">
                      {monto(pa.venta)}
                      {anterior && <div className="text-xs font-normal text-zinc-500"><VsAnterior actual={pa.venta} anterior={anterior.porArea.get(a.id) ?? 0} mes={mesAnt} /></div>}
                    </td>
                    <td className="td whitespace-nowrap text-right tabular-nums">{monto(pa.aFacturar)}</td>
                    <td className="td whitespace-nowrap text-right tabular-nums">{monto(pa.aCobrar)}</td>
                    <td className={`td text-right tabular-nums ${pa.sinRespuesta ? "font-semibold text-red-700" : ""}`}>{pa.sinRespuesta || "—"}</td>
                    <td className={`td whitespace-nowrap text-right tabular-nums ${bajo ? "text-red-700" : pa.venta ? "text-green-700" : ""}`}>
                      {pa.venta ? pesos(pa.contribucionReal) : "—"}
                      {gastosA > 0 && <div className="text-xs text-zinc-500">gastos {pesos(gastosA)}</div>}
                    </td>
                    <td className={`td text-right font-semibold tabular-nums ${bajo ? "text-red-700" : pa.venta ? "text-green-700" : ""}`}>{pa.venta ? porcentaje(pa.margenRealPct) : "—"}</td>
                    <td className="td text-right">
                      <button type="button" className="text-xs text-quo-600 hover:underline" onClick={() => { setArea(a.id); scrollTo(0, 0); }}>Ver →</button>
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </section>
      )}

      <section className="card">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <h2 className="text-xs font-semibold uppercase tracking-wide text-zinc-500">
            {ver === "venta" ? b.titulo : ver === "contribucion" ? "Contribución" : "Resultado"} por mes · {nombreMes(panel.serie[0].mes)} a {nombreMes(panel.serie.at(-1)!.mes)} · {nombreArea}{cliente ? ` · ${cliente}` : ""}
          </h2>
          <div className="flex items-center gap-2 text-xs text-zinc-500">
            Ver:
            <div className="flex overflow-hidden rounded-md border border-zinc-300" role="group" aria-label="Qué muestra el gráfico">
              {([["venta", b.titulo], ["contribucion", "Contribución"], ["resultado", "Resultado"]] as const).map(([k, t]) => (
                <button
                  key={k}
                  type="button"
                  aria-pressed={ver === k}
                  onClick={() => setVer(k)}
                  className={`border-zinc-300 px-2.5 py-1 text-sm [&+&]:border-l ${ver === k ? "bg-zinc-900 font-medium text-white" : "bg-white text-zinc-700 hover:bg-zinc-50"}`}
                >
                  {t}
                </button>
              ))}
            </div>
          </div>
        </div>
        {ver === "resultado" && (
          <p className="mt-1 text-xs text-zinc-500">
            Contribución real{conGastos ? " menos los gastos generales de Agencia" : ""}. Las líneas sin factura de compra cuentan con lo presupuestado.
          </p>
        )}
        <Grafico
          meses={panel.serie.map((x) => x.mes)}
          series={(area ? [{ a: areas.find((x) => x.id === area)!, panel }] : porArea).map(({ a, panel: pa }) => ({
            id: a.id,
            nombre: a.nombre,
            color: colorDe(areas, a.id),
            valores: pa.serie.map((x) =>
              ver === "venta"
                ? x.monto
                : redondear(x.contribucion - (ver === "resultado" && conGastos && a.id === agenciaId ? gastosDelMes(gastos, x.mes) : 0)),
            ),
          }))}
          anterior={anterior && ver === "venta" ? { valores: anterior.serie, color: area ? colorDe(areas, area) : "#a1a1aa" } : null}
        />
      </section>

      {area !== "" && area === agenciaId && <Agencia panel={panel} gastos={cliente ? [] : gastos} mes={mes} />}

      <div className="grid gap-4 2xl:grid-cols-2">
        <Enviados panel={panel} />
        <section className="card overflow-x-auto">
          <h2 className="mb-2 text-xs font-semibold uppercase tracking-wide text-zinc-500">Por cliente</h2>
          {panel.porCliente.length ? (
            <table className="w-full">
              <thead>
                <tr>
                  <th className="th">Cliente</th>
                  <th className="th text-right">{b.titulo} ({nombreMes(mes)})</th>
                  <th className="th text-right">A facturar</th>
                  <th className="th text-right">A cobrar</th>
                  <th className="th text-right">Contribución</th>
                  <th className="th text-right">Margen</th>
                </tr>
              </thead>
              <tbody>
                {panel.porCliente.map((c) => (
                  <tr key={c.cliente}>
                    <td className="td">{c.cliente}</td>
                    <td className="td whitespace-nowrap text-right tabular-nums">{pesos(c.venta)}</td>
                    <td className="td whitespace-nowrap text-right tabular-nums">{pesos(c.aFacturar)}</td>
                    <td className="td whitespace-nowrap text-right tabular-nums">{pesos(c.aCobrar)}</td>
                    <td className="td whitespace-nowrap text-right tabular-nums">{c.venta ? pesos(c.contribucion) : "—"}</td>
                    <td className={`td whitespace-nowrap text-right tabular-nums ${c.venta && c.contribucion / c.venta < MARGEN_BAJO ? "text-red-700" : ""}`}>
                      {c.venta ? porcentaje((c.contribucion / c.venta) * 100) : "—"}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          ) : (
            <p className="text-sm text-zinc-500">Nada para mostrar con estos filtros.</p>
          )}
        </section>
      </div>

      <PorPresupuesto panel={panel} mes={mes} />

      <details className="group">
        <summary className="card flex cursor-pointer list-none items-center gap-2 py-3 text-sm hover:bg-zinc-50">
          <span className="transition-transform group-open:rotate-90">▸</span>
          <b>Más análisis</b>
          <span className="text-zinc-500">tiempos · ranking de clientes · embudo · margen por rubro · proveedores</span>
        </summary>
        <div className="mt-4">
          <Nivel2 d={panel2} mes={mes} />
        </div>
      </details>
    </div>
  );
}

/** Panel nivel 2: tiempos, ranking de clientes, embudo, margen por rubro y proveedores. */
function Nivel2({ d, mes }: { d: Panel2; mes: string }) {
  const [abierto, setAbierto] = useState<string | null>(null);
  const tres = `${nombreMes(sumarMeses(mes, -2))} a ${nombreMes(mes)}`;
  const dias = (n: number | null) => (n == null ? "—" : `${n} ${n === 1 ? "día" : "días"}`);
  const maxVenta = Math.max(...d.ranking.map((c) => c.venta), 1);
  const e = d.embudo;
  const pasos = [
    { nombre: "Elaborados", n: e.elaborados, extra: "" },
    { nombre: "Enviados", n: e.enviados, extra: e.elaborados ? ` · ${Math.round((e.enviados / e.elaborados) * 100)} %` : "" },
    { nombre: "Aprobados", n: e.aprobados, extra: e.enviados ? ` · ${Math.round((e.aprobados / e.enviados) * 100)} % de los enviados` : "" },
    { nombre: "Facturados", n: e.facturados, extra: "" },
    { nombre: "Cobrados", n: e.cobrados, extra: "" },
  ];
  const titulo = (t: string) => <h2 className="mb-2 text-xs font-semibold uppercase tracking-wide text-zinc-500">{t}</h2>;
  return (
    <div className="space-y-4">
      <h2 className="pt-2 text-sm font-semibold text-zinc-700">Tiempos y rendimiento · {tres}</h2>
      <section className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
        <Tarjeta titulo="Ticket promedio" valor={d.tiempos.ticketPromedio == null ? "—" : pesos(d.tiempos.ticketPromedio)} detalle="venta promedio por presupuesto aprobado" />
        <Tarjeta titulo="Días para aprobar" valor={dias(d.tiempos.diasAprobar)} detalle="promedio desde que se envía hasta que se aprueba" />
        <Tarjeta titulo="Días para facturar" valor={dias(d.tiempos.diasFacturar)} detalle="desde que se aprueba hasta que tiene FC" />
        <Tarjeta titulo="Días para cobrar" valor={dias(d.tiempos.diasCobrar)} detalle="desde la FC hasta el cobro (con Sigma, exacto)" />
      </section>

      <div className="grid gap-4 lg:grid-cols-2">
        <section className="card overflow-x-auto">
          {titulo(`Ranking de clientes · ${tres}`)}
          {d.ranking.length ? (
            <table className="w-full">
              <thead>
                <tr><th className="th">Cliente</th><th className="th">Vendido</th><th className="th text-right">Margen</th><th className="th text-right">Cobra en</th></tr>
              </thead>
              <tbody>
                {d.ranking.map((c) => (
                  <Fragment key={c.nombre}>
                    <tr className="cursor-pointer hover:bg-zinc-50" onClick={() => setAbierto(abierto === c.nombre ? null : c.nombre)} title="Ver por marca">
                      <td className="td"><span className="mr-1 text-zinc-400">{abierto === c.nombre ? "▾" : "▸"}</span>{c.nombre}</td>
                      <td className="td">
                        <span className="flex items-center gap-2">
                          <span className="inline-block h-2.5 rounded-r bg-[#257de0]" style={{ width: `${Math.max(4, (c.venta / maxVenta) * 120)}px` }} aria-hidden />
                          <span className="whitespace-nowrap text-xs tabular-nums">{pesos(c.venta)}</span>
                        </span>
                      </td>
                      <td className="td text-right tabular-nums">{c.margenPct == null ? "—" : `${decimal(c.margenPct)} %`}</td>
                      <td className="td text-right">
                        {c.cobraEn == null ? <span className="text-zinc-400">—</span> : (
                          <span className={`rounded-full px-2 py-0.5 text-xs font-semibold ${c.cobraEn >= 45 ? "bg-red-100 text-red-800" : c.cobraEn >= 30 ? "bg-amber-100 text-amber-900" : "bg-green-100 text-green-800"}`}>{dias(c.cobraEn)}</span>
                        )}
                      </td>
                    </tr>
                    {abierto === c.nombre &&
                      c.marcas.map((m) => (
                        <tr key={m.nombre} className="bg-zinc-50 text-sm">
                          <td className="td pl-8 text-zinc-600">{m.nombre}</td>
                          <td className="td text-xs tabular-nums text-zinc-600">{pesos(m.venta)} · {m.cantidad} {m.cantidad === 1 ? "presupuesto" : "presupuestos"}</td>
                          <td className="td text-right tabular-nums text-zinc-600">{m.margenPct == null ? "—" : `${decimal(m.margenPct)} %`}</td>
                          <td className="td" />
                        </tr>
                      ))}
                  </Fragment>
                ))}
              </tbody>
            </table>
          ) : <p className="text-sm text-zinc-500">No hay presupuestos aprobados en estos meses.</p>}
          <p className="mt-2 text-xs text-zinc-500">Tocá un cliente para verlo por marca.</p>
        </section>

        <section className="card">
          {titulo(`Embudo · elaborados de ${tres}`)}
          <div className="space-y-1.5">
            {pasos.map((p) => (
              <div key={p.nombre} className="grid grid-cols-[90px_1fr] items-center gap-3 text-sm sm:grid-cols-[110px_1fr]">
                <span>{p.nombre}</span>
                <span className="flex items-center gap-2">
                  <span className="inline-block h-5 rounded-r bg-[#257de0]" style={{ width: `${e.elaborados ? Math.max(2, (p.n / e.elaborados) * 100) : 0}%`, maxWidth: "60%" }} aria-hidden />
                  <span className="whitespace-nowrap text-xs tabular-nums"><b>{p.n}</b>{p.extra}</span>
                </span>
              </div>
            ))}
          </div>
          <p className="mt-3 text-xs text-zinc-500">Rechazados: {e.rechazados} · Cancelados: {e.cancelados} · Todavía sin respuesta: {e.sinRespuesta}</p>
        </section>

        <section className="card overflow-x-auto">
          {titulo(`Margen por rubro · aprobados de ${nombreMes(mes)}`)}
          {d.porRubro.length ? (
            <table className="w-full">
              <thead><tr><th className="th">Rubro</th><th className="th text-right">Vendido</th><th className="th text-right">Margen</th></tr></thead>
              <tbody>
                {d.porRubro.map((r) => (
                  <tr key={r.nombre}>
                    <td className="td">{r.nombre}</td>
                    <td className="td text-right tabular-nums">{pesos(r.venta)}</td>
                    <td className="td text-right tabular-nums">{r.margenPct == null ? "—" : `${decimal(r.margenPct)} %`}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          ) : <p className="text-sm text-zinc-500">No hay presupuestos aprobados en {nombreMes(mes)}.</p>}
        </section>

        <section className="card overflow-x-auto">
          {titulo(`Proveedores con más gasto · aprobados de ${nombreMes(mes)}`)}
          {d.porProveedor.length ? (
            <table className="w-full">
              <thead><tr><th className="th">Proveedor</th><th className="th text-right">Costo</th><th className="th text-right">Presupuestos</th></tr></thead>
              <tbody>
                {d.porProveedor.map((p) => (
                  <tr key={p.nombre}>
                    <td className="td">{p.nombre}</td>
                    <td className="td text-right tabular-nums">{pesos(p.costo)}</td>
                    <td className="td text-right tabular-nums">{p.presupuestos}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          ) : <p className="text-sm text-zinc-500">No hay presupuestos aprobados en {nombreMes(mes)}.</p>}
        </section>
      </div>
    </div>
  );
}

type Tono = "verde" | "rojo";

/** Tarjeta del panel. tono: verde (bueno) o rojo (malo) la pinta llena, como una alarma. */
function Tarjeta({ titulo, valor, detalle, alerta, href, tono, icono, grande }: { titulo: string; valor: string; detalle: React.ReactNode; alerta?: boolean; href?: string; tono?: Tono; icono?: string; grande?: boolean }) {
  const contenido = (
    <>
      <p className={`flex items-baseline justify-between gap-2 text-xs font-medium ${tono ? "text-white/85" : "text-zinc-500"}`}>
        {titulo}
        {href && <span className="shrink-0 underline group-hover:opacity-100">Ver →</span>}
        {!href && icono && <span className="text-xl leading-none text-white" aria-hidden>{icono}</span>}
      </p>
      <p className={`mt-0.5 whitespace-nowrap font-bold tabular-nums ${grande ? "text-3xl" : "text-2xl"} ${tono ? "text-white" : alerta ? "text-red-700" : ""}`}>{valor}</p>
      <p className={`mt-0.5 text-xs ${tono ? "text-white/85" : "text-zinc-500"}`}>{detalle}</p>
    </>
  );
  const clase = tono === "verde"
    ? "card border-green-600 bg-green-600 shadow-lg shadow-green-600/30"
    : tono === "rojo"
      ? "card border-red-600 bg-red-600 shadow-lg shadow-red-600/30"
      : `card ${alerta ? "border-red-300" : ""}`;
  // Con link, toda la tarjeta lleva a la lista con esos mismos filtros.
  return href ? (
    <Link href={href} className={`${clase} group block transition hover:border-zinc-400 hover:shadow-sm`}>{contenido}</Link>
  ) : (
    <div className={clase}>{contenido}</div>
  );
}

/** Cartelito "▲ 18 %" verde o "▼ 6 %" rojo. */
function Cambio({ v, sufijo = "%" }: { v: number; sufijo?: string }) {
  return (
    <span className={`inline-block whitespace-nowrap rounded-full px-2 py-0.5 text-xs font-bold ${v >= 0 ? "bg-green-100 text-green-800" : "bg-red-100 text-red-800"}`}>
      {v >= 0 ? "▲" : "▼"} {decimal(Math.abs(v))} {sufijo}
    </span>
  );
}

/** "▲ 18 % vs. Dic 25", o aviso si ese mes no tiene datos. */
function VsAnterior({ actual, anterior, mes }: { actual: number; anterior: number; mes: string }) {
  const v = variacion(actual, anterior);
  if (v == null) return <>Sin datos de {nombreMes(mes)} para comparar</>;
  return (
    <>
      <Cambio v={v} /> vs. {nombreMes(mes)} ({pesos(anterior)})
    </>
  );
}

function Numeros({ panel, anterior, titulo, mes, base, filtros }: { panel: Panel; anterior: { venta: number; mes: string } | null; titulo: string; mes: string; base: Base; filtros: { area?: string; cliente?: string; volver: string } }) {
  const v = panel.variacionPct;
  // Lo vendido: en Facturación, las facturas de ese período; en Ejecución, los presupuestos con evento/certificación en el mes.
  const finDeMes = `${mes}-${String(new Date(Number(mes.slice(0, 4)), Number(mes.slice(5, 7)), 0).getDate()).padStart(2, "0")}`;
  const verVenta =
    base === "fac"
      ? enlace("/facturacion", { ...filtros, mostrar: "facturado", periodo: mes })
      : base === "eje"
        ? enlace("/presupuestos", { ...filtros, estado: "aprobado", eventoDesde: `${mes}-01`, eventoHasta: finDeMes })
        : undefined;
  return (
    <>
      <section className="grid gap-3 md:grid-cols-3" aria-label="Resumen del mes">
        <Tarjeta
          titulo={`${titulo} en ${nombreMes(mes)}`}
          valor={pesos(panel.venta)}
          href={verVenta}
          detalle={
            <>
              {panel.cantidad} {panel.cantidad === 1 ? "presupuesto" : "presupuestos"}
              {v != null && (
                <> · <Cambio v={v} /> vs. el mes anterior</>
              )}
              {anterior && <><br /><VsAnterior actual={panel.venta} anterior={anterior.venta} mes={anterior.mes} /></>}
              {base === "eje" && panel.sinFecha > 0 && <> · {panel.sinFecha} aprobados sin fecha de evento/certificación</>}
            </>
          }
        />
        <Tarjeta titulo="Pendiente de facturar" href={enlace("/facturacion", { ...filtros, mostrar: "pendiente" })} valor={pesos(panel.aFacturar)} detalle={`${panel.cantAFacturar} ${panel.cantAFacturar === 1 ? "presupuesto aprobado" : "presupuestos aprobados"} sin FC N°`} />
        <Tarjeta titulo="Facturado sin cobrar" href={enlace("/facturacion", { ...filtros, mostrar: "sin-cobrar" })} valor={pesos(panel.aCobrar)} detalle={`${panel.cantACobrar} ${panel.cantACobrar === 1 ? "factura" : "facturas"} con pago pendiente`} />
      </section>
      <section className="grid gap-3 md:grid-cols-2" aria-label="Seguimiento">
        <Tarjeta
          titulo={`⚠ Enviados sin respuesta (${DIAS_SIN_RESPUESTA} días o más)`}
          valor={String(panel.sinRespuesta)}
          detalle={panel.sinRespuesta ? `${pesos(panel.sinRespuestaVenta)} de venta en juego` : "Ninguno"}
          alerta={panel.sinRespuesta > 0}
          href={enlace("/presupuestos", { ...filtros, estado: "enviado" })}
        />
        <Tarjeta
          titulo="Tasa de aprobación · últimos 3 meses"
          valor={porcentaje(panel.tasa.pct)}
          detalle={`${panel.tasa.aprobados} aprobados de ${panel.tasa.total} con respuesta (por fecha de elaboración)`}
        />
      </section>
    </>
  );
}

function Enviados({ panel }: { panel: Panel }) {
  const router = useRouter();
  // Sin enviados pendientes no ocupa lugar (la tarjeta de arriba ya dice "Ninguno").
  if (!panel.enviados.length) return null;
  return (
    <section className="card overflow-x-auto">
      <h2 className="mb-2 text-xs font-semibold uppercase tracking-wide text-zinc-500">Enviados esperando respuesta</h2>
      {panel.enviados.length ? (
        <table className="w-full">
          <thead>
            <tr>
              <th className="th">Proyecto</th>
              <th className="th">Cliente</th>
              <th className="th">Enviado</th>
              <th className="th text-right">Venta</th>
            </tr>
          </thead>
          <tbody>
            {panel.enviados.map(({ p, dias }) => (
              <tr key={p.id} className="cursor-pointer hover:bg-zinc-50" onClick={() => router.push(`/presupuestos/${p.id}`)}>
                <td className="td">
                  <Link href={`/presupuestos/${p.id}`} className="font-medium hover:underline">{p.titulo}</Link>{" "}
                  <span className="font-mono text-xs text-zinc-500">{p.codigo}</span>
                </td>
                <td className="td">{[p.cliente, p.marca].filter(Boolean).join(" · ") || "—"}</td>
                <td className="td whitespace-nowrap">
                  {dias == null ? (
                    <span className="text-xs text-zinc-400">sin fecha</span>
                  ) : (
                    <span className={`rounded-full px-2 py-0.5 text-[11px] font-semibold ${dias >= DIAS_SIN_RESPUESTA ? "bg-red-100 text-red-800" : "bg-amber-50 text-amber-800"}`}>
                      {dias <= 0 ? "hoy" : `hace ${dias} ${dias === 1 ? "día" : "días"}`}
                    </span>
                  )}
                </td>
                <td className="td whitespace-nowrap text-right tabular-nums">{pesos(p.venta)}</td>
              </tr>
            ))}
          </tbody>
        </table>
      ) : (
        <p className="text-sm text-zinc-500">No hay presupuestos enviados esperando respuesta.</p>
      )}
    </section>
  );
}

type Serie = { id: string; nombre: string; color: string; valores: number[] };

/**
 * Barras por mes. Con varias áreas, cada barra se apila por área (un color fijo por área, con leyenda); al pasar el
 * mouse se ve el detalle de cada área y el total.
 */
function Grafico({ meses, series, anterior }: { meses: string[]; series: Serie[]; anterior: { valores: number[]; color: string } | null }) {
  const [activoElegido, setActivo] = useState<number | null>(null);
  // Si cambia el rango (otro mes, menos barras), el resaltado anterior puede quedar afuera.
  const activo = activoElegido != null && activoElegido < meses.length ? activoElegido : null;
  const W = 1000, H = 240, izq = 48, abajo = 24, arriba = 18, GAP = 2;
  const totales = meses.map((_, i) => series.reduce((s, x) => s + x.valores[i], 0));
  const max = Math.max(...totales, ...(anterior?.valores ?? []), 1) * 1.1;
  const alto = H - abajo - arriba;
  const paso = (W - izq) / meses.length;
  // Comparando, cada mes lleva dos barras: la del año anterior (más clara) a la izquierda y la del año elegido.
  const SEP = 3;
  const ancho = anterior ? Math.min(30, paso * 0.34) : Math.min(40, paso * 0.55);
  // Líneas de guía en números redondos.
  const bruto = max / 3;
  const potencia = 10 ** Math.floor(Math.log10(bruto));
  const guia = [1, 2, 5, 10].map((m) => m * potencia).find((g) => g >= bruto) ?? bruto;
  const guias = Array.from({ length: Math.floor(max / guia) + 1 }, (_, i) => i * guia);
  const y = (v: number) => arriba + alto - (v / max) * alto;
  const ultimo = meses.length - 1;
  const varias = series.length > 1;
  const sinAnterior = anterior != null && anterior.valores.every((v) => !v);

  if (totales.every((t) => !t)) return <p className="py-8 text-center text-sm text-zinc-500">Todavía no hay ventas para mostrar con estos filtros.</p>;

  /** Rectángulo con las esquinas de arriba redondeadas (solo el segmento de más arriba de cada barra). */
  const barra = (x: number, top: number, bottom: number, redondear: boolean) => {
    const r = redondear ? Math.min(4, ancho / 2, (bottom - top) / 2) : 0;
    return `M${x},${bottom} V${top + r} Q${x},${top} ${x + r},${top} H${x + ancho - r} Q${x + ancho},${top} ${x + ancho},${top + r} V${bottom} Z`;
  };

  return (
    <div className="mt-2">
      {(varias || anterior) && (
        <ul className="mb-1 flex flex-wrap gap-x-4 gap-y-1 text-xs text-zinc-600" aria-label="Referencias">
          {series.map((s) => (
            <li key={s.id} className="flex items-center gap-1.5">
              <span className="inline-block size-2.5 rounded-sm" style={{ background: s.color }} aria-hidden />
              {s.nombre}
            </li>
          ))}
          {anterior && (
            <li className="flex items-center gap-1.5">
              <span className="inline-block size-2.5 rounded-sm" style={{ background: anterior.color, opacity: 0.35 }} aria-hidden />
              Mismo mes del año anterior{varias ? " (total)" : ""}
            </li>
          )}
        </ul>
      )}
      <div className="overflow-x-auto">
        <div className="relative min-w-[640px]">
          <svg viewBox={`0 0 ${W} ${H}`} className="block h-auto w-full" role="img" aria-label={`Ventas por mes de ${nombreMes(meses[0])} a ${nombreMes(meses[ultimo])}`}>
            {guias.map((g) => (
              <g key={g}>
                <line x1={izq} x2={W} y1={y(g)} y2={y(g)} stroke="#ececec" />
                <text x={izq - 6} y={y(g) + 4} textAnchor="end" fontSize={11} fill="#71717a">{g ? millones(g) : "0"}</text>
              </g>
            ))}
            {meses.map((mes, i) => {
              const xAnt = izq + i * paso + (paso - 2 * ancho - SEP) / 2;
              const x = anterior ? xAnt + ancho + SEP : izq + i * paso + (paso - ancho) / 2;
              const vAnt = anterior?.valores[i] ?? 0;
              // Segmentos de abajo hacia arriba en el orden de las áreas, con 2 px de separación.
              const conValor = series.filter((s) => s.valores[i] > 0);
              let base = arriba + alto;
              const segmentos = conValor.map((s, k) => {
                const h = (s.valores[i] / max) * alto;
                const bottom = base;
                const top = bottom - h + (k < conValor.length - 1 ? GAP : 0);
                base = bottom - h;
                return <path key={s.id} d={barra(x, Math.min(top, bottom), bottom, k === conValor.length - 1)} fill={s.color} opacity={activo == null || activo === i ? 1 : 0.55} />;
              });
              return (
                <g key={mes} onMouseEnter={() => setActivo(i)} onMouseLeave={() => setActivo(null)}>
                  {anterior && vAnt > 0 && (
                    <path d={barra(xAnt, y(vAnt), arriba + alto, true)} fill={anterior.color} opacity={activo == null || activo === i ? 0.35 : 0.2} />
                  )}
                  {segmentos}
                  {i === ultimo && totales[i] > 0 && (
                    <text x={x + ancho / 2} y={y(totales[i]) - 6} textAnchor="middle" fontSize={11} fontWeight={600} fill="#18181b">{millones(totales[i])}</text>
                  )}
                  <text x={izq + i * paso + paso / 2} y={H - 6} textAnchor="middle" fontSize={11} fill="#71717a">{nombreMes(mes)}</text>
                  <rect x={izq + i * paso} y={arriba} width={paso} height={alto} fill="transparent" />
                </g>
              );
            })}
          </svg>
          {activo != null && (
            <div
              // Al costado de la barra y arriba del gráfico (a la derecha en la primera mitad, a la izquierda en la segunda),
              // para que no se corte arriba ni en los bordes.
              className="pointer-events-none absolute z-10 rounded-md bg-zinc-900 px-2.5 py-1.5 text-xs text-white shadow"
              style={{
                left: `${((izq + activo * paso + (activo >= meses.length / 2 ? (paso - ancho) / 2 - 6 : (paso + ancho) / 2 + 6)) / W) * 100}%`,
                top: `${(arriba / H) * 100}%`,
                transform: activo >= meses.length / 2 ? "translateX(-100%)" : undefined,
              }}
            >
              <p className="font-semibold">{nombreMes(meses[activo])}</p>
              {varias &&
                series.map((s) => (
                  <p key={s.id} className="flex items-center gap-1.5 whitespace-nowrap">
                    <span className="inline-block size-2 rounded-sm" style={{ background: s.color }} aria-hidden />
                    {s.nombre}: <span className="tabular-nums">{pesos(s.valores[activo])}</span>
                  </p>
                ))}
              <p className="whitespace-nowrap">{varias ? "Total: " : ""}<b className="tabular-nums">{pesos(totales[activo])}</b></p>
              {anterior && (
                <p className="mt-0.5 whitespace-nowrap border-t border-white/20 pt-0.5 text-zinc-300">
                  {nombreMes(sumarMeses(meses[activo], -12))}: <span className="tabular-nums">{anterior.valores[activo] ? pesos(anterior.valores[activo]) : "sin datos"}</span>
                  {(() => {
                    const v = variacion(totales[activo], anterior.valores[activo]);
                    return v == null ? null : <b className={v >= 0 ? "text-green-300" : "text-red-300"}> {v >= 0 ? "▲" : "▼"} {decimal(Math.abs(v))} %</b>;
                  })()}
                </p>
              )}
            </div>
          )}
        </div>
      </div>
      {sinAnterior && (
        <p className="mt-1 text-xs text-zinc-500">
          Todavía no hay datos de {nombreMes(sumarMeses(meses[0], -12))} a {nombreMes(sumarMeses(meses[ultimo], -12))}: la comparación se va a ver a medida que se carguen los meses del año siguiente.
        </p>
      )}
    </div>
  );
}

const esAgencia = (a: { nombre: string }) => a.nombre.trim().toLowerCase() === "agencia";

/** Debajo de este margen, un presupuesto o cliente se marca en rojo. */
const MARGEN_BAJO = 0.15;

/** "+1,8 pp" en verde o "−0,6 pp" en rojo. */
function Puntos({ real, ppto, sobreColor }: { real: number | null; ppto: number | null; sobreColor?: boolean }) {
  if (real == null || ppto == null || Math.abs(real - ppto) < 0.05) return null;
  const d = real - ppto;
  return <span className={sobreColor ? "font-bold text-white" : d > 0 ? "text-green-700" : "text-red-700"}>{d > 0 ? "+" : "−"}{decimal(Math.abs(d))} pp</span>;
}

/** Rentabilidad del mes: costo real (facturas de compra), contribución y, si corresponde, gastos de Agencia y resultado. */
function Rentabilidad({ panel, mes, gastos, agencia }: { panel: Panel; mes: string; gastos: number | null; agencia: boolean }) {
  const resultado = redondear(panel.contribucionReal - (gastos ?? 0));
  // Contribución: verde si el margen real es bueno; roja si es negativa o queda por debajo del mínimo.
  const tonoContrib: Tono | undefined = !panel.venta ? undefined : panel.contribucionReal < 0 || (panel.margenRealPct ?? 0) < MARGEN_BAJO * 100 ? "rojo" : "verde";
  return (
    <section aria-label="Rentabilidad del mes">
      <h2 className="mb-2 text-xs font-semibold uppercase tracking-wide text-zinc-500">Rentabilidad del mes · {nombreMes(mes)}</h2>
      <div className={`grid gap-3 sm:grid-cols-2 ${gastos != null ? "lg:grid-cols-4" : ""}`}>
        <Tarjeta
          titulo={agencia ? "Costo de los presupuestos" : "Costo real"}
          valor={pesos(panel.costoReal)}
          detalle={panel.sinFactura ? `${pesos(panel.sinFactura)} todavía sin factura de compra (cuenta lo presupuestado)` : "de las facturas de compra"}
        />
        <Tarjeta
          titulo="Contribución"
          valor={pesos(panel.contribucionReal)}
          tono={tonoContrib}
          icono={tonoContrib === "verde" ? "▲" : tonoContrib === "rojo" ? "▼" : undefined}
          detalle={
            <>
              venta − costo real − impuestos · margen real <b>{porcentaje(panel.margenRealPct)}</b>{" "}
              {panel.margenRealPct != null && panel.margenPct != null && Math.abs(panel.margenRealPct - panel.margenPct) >= 0.05 && (
                <>(<Puntos real={panel.margenRealPct} ppto={panel.margenPct} sobreColor={!!tonoContrib} /> vs. presupuestado)</>
              )}
            </>
          }
        />
        {gastos != null && (
          <>
            <Tarjeta titulo="Gastos generales de Agencia" valor={pesos(gastos)} detalle="compras de Agencia que no son de ningún presupuesto" />
            <Tarjeta
              titulo={(agencia ? "Resultado de Agencia" : "Resultado del mes").toUpperCase()}
              valor={pesos(resultado)}
              grande
              tono={resultado >= 0 ? "verde" : "rojo"}
              icono={resultado >= 0 ? "✔" : "⚠"}
              detalle={`contribución − gastos generales de Agencia · ${resultado >= 0 ? "ganancia" : "pérdida"}`}
            />
          </>
        )}
      </div>
    </section>
  );
}

/** Lo que dejó cada presupuesto vendido en el mes, los que peor salieron primero. */
function PorPresupuesto({ panel, mes }: { panel: Panel; mes: string }) {
  const router = useRouter();
  if (!panel.porPresupuesto.length) return null;
  return (
    <section className="card overflow-x-auto">
      <h2 className="mb-2 text-xs font-semibold uppercase tracking-wide text-zinc-500">Rentabilidad por presupuesto · {nombreMes(mes)}</h2>
      <table className="w-full">
        <thead>
          <tr>
            <th className="th">Presupuesto</th>
            <th className="th hidden md:table-cell">Cliente</th>
            <th className="th text-right">Venta</th>
            <th className="th text-right">Costo real</th>
            <th className="th text-right">Contribución</th>
            <th className="th text-right">Margen</th>
          </tr>
        </thead>
        <tbody>
          {panel.porPresupuesto.map((x) => {
            const bajo = x.margenPct != null && x.margenPct < MARGEN_BAJO * 100;
            const ir = () => router.push(`/presupuestos/${x.p.id}/costos`);
            return (
              <tr key={x.p.id} className={`cursor-pointer ${bajo ? "bg-red-50 hover:bg-red-100" : "hover:bg-zinc-50"}`} onClick={ir}>
                <td className="td">
                  <Link href={`/presupuestos/${x.p.id}/costos`} className="font-medium hover:underline" onClick={(e) => e.stopPropagation()}>{x.p.codigo ?? "s/código"}</Link>{" "}
                  <span className="text-xs text-zinc-500">{x.p.titulo}</span>
                </td>
                <td className="td hidden md:table-cell">{x.p.cliente ?? "—"}</td>
                <td className="td whitespace-nowrap text-right tabular-nums">{pesos(x.venta)}</td>
                <td className="td whitespace-nowrap text-right tabular-nums">
                  {pesos(x.costo)}
                  {x.sinFactura > 0 && <span className="ml-1 rounded-full bg-zinc-100 px-1.5 py-0.5 text-xs text-zinc-600" title="Líneas sin factura de compra: cuentan con lo presupuestado">pendiente</span>}
                </td>
                <td className={`td whitespace-nowrap text-right font-semibold tabular-nums ${x.contribucion < 0 || bajo ? "text-red-700" : "text-green-700"}`}>{pesos(x.contribucion)}</td>
                <td className="td whitespace-nowrap text-right tabular-nums">
                  {x.margenPct != null && (
                    <span className={`inline-block rounded-full px-2 py-0.5 text-sm font-bold ${bajo ? "bg-red-100 text-red-800" : "bg-green-100 text-green-800"}`}>
                      {bajo ? "⚠" : "▲"} {porcentaje(x.margenPct)}
                    </span>
                  )}{" "}
                  <span className="text-xs font-normal"><Puntos real={x.margenPct} ppto={x.margenPptoPct} /></span>
                </td>
              </tr>
            );
          })}
        </tbody>
      </table>
      <p className="mt-2 text-xs text-zinc-500">Los que peor salieron arriba (en rojo, menos de {MARGEN_BAJO * 100} % de margen). Tocá uno para ver sus costos reales.</p>
    </section>
  );
}

/** Pestaña Agencia: lo que factura, el costo de sus presupuestos y los gastos generales, mes por mes y por cuenta. */
function Agencia({ panel, gastos, mes }: { panel: Panel; gastos: PanelGasto[]; mes: string }) {
  const seis = ultimosMeses(mes, 6).filter((m) => m >= PRIMER_MES);
  const tres = ultimosMeses(mes, 3).filter((m) => m >= PRIMER_MES);
  const cuentas = gastosPorCuenta(gastos, tres);
  const serie = new Map(panel.serie.map((x) => [x.mes, x]));
  return (
    <div className="grid gap-4 lg:grid-cols-2">
      <section className="card overflow-x-auto">
        <h2 className="mb-2 text-xs font-semibold uppercase tracking-wide text-zinc-500">Agencia por mes · {nombreMes(seis[0])} a {nombreMes(mes)}</h2>
        <table className="w-full">
          <thead>
            <tr>
              <th className="th">Mes</th>
              <th className="th text-right">Facturado</th>
              <th className="th text-right">Contribución</th>
              <th className="th text-right">Gastos generales</th>
              <th className="th text-right">Resultado</th>
            </tr>
          </thead>
          <tbody>
            {seis.map((m) => {
              const x = serie.get(m) ?? { monto: 0, contribucion: 0 };
              const g = gastosDelMes(gastos, m);
              const r = redondear(x.contribucion - g);
              return (
                <tr key={m} className={m === mes ? "font-semibold" : ""}>
                  <td className="td">{nombreMes(m)}</td>
                  <td className="td whitespace-nowrap text-right tabular-nums">{pesos(x.monto)}</td>
                  <td className="td whitespace-nowrap text-right tabular-nums">{pesos(x.contribucion)}</td>
                  <td className="td whitespace-nowrap text-right tabular-nums">{pesos(g)}</td>
                  <td className={`td whitespace-nowrap text-right tabular-nums ${r >= 0 ? "text-green-700" : "text-red-700"}`}>{pesos(r)}</td>
                </tr>
              );
            })}
          </tbody>
        </table>
      </section>
      <section className="card overflow-x-auto">
        <h2 className="mb-2 text-xs font-semibold uppercase tracking-wide text-zinc-500">Gastos generales por cuenta · {nombreMes(tres[0])} a {nombreMes(mes)}</h2>
        {cuentas.length ? (
          <table className="w-full">
            <thead>
              <tr>
                <th className="th">Cuenta</th>
                {tres.map((m) => <th key={m} className="th text-right">{nombreMes(m)}</th>)}
              </tr>
            </thead>
            <tbody>
              {cuentas.map((c) => (
                <tr key={c.cuenta}>
                  <td className="td">{c.cuenta}</td>
                  {c.valores.map((v, i) => <td key={i} className="td whitespace-nowrap text-right tabular-nums">{v ? pesos(v) : "—"}</td>)}
                </tr>
              ))}
              <tr className="font-semibold">
                <td className="td">Total</td>
                {tres.map((m) => <td key={m} className="td whitespace-nowrap text-right tabular-nums">{pesos(gastosDelMes(gastos, m))}</td>)}
              </tr>
            </tbody>
          </table>
        ) : (
          <p className="text-sm text-zinc-500">No hay gastos generales cargados en estos meses (se cargan en Compras, con una cuenta CMV AGENCIA).</p>
        )}
      </section>
    </div>
  );
}
