"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useMemo, useState } from "react";
import { DIAS_SIN_RESPUESTA, decimal, pesos } from "@/lib/formato";
import { alfabetico } from "@/lib/opciones";
import { BASES, calcularPanel, nombreMes, ultimosMeses, type Base, type Panel, type PanelFactura, type PanelPpto } from "@/lib/panel";

type Area = { id: string; nombre: string };

const porcentaje = (n: number | null) => (n == null ? "—" : `${decimal(n)} %`);
const millones = (n: number) => `${decimal(Math.round((n / 1e6) * 10) / 10)} M`;

/** Panel: números del mes por área, con la base de ventas elegida (facturación, aprobación o ejecución). */
export function PanelVista({ pptos, facturas, areas, hoy }: { pptos: PanelPpto[]; facturas: PanelFactura[]; areas: Area[]; hoy: string }) {
  const meses = useMemo(() => ultimosMeses(hoy.slice(0, 7), 18).reverse(), [hoy]);
  const [mes, setMes] = useState(meses[0]);
  const [cliente, setCliente] = useState("");
  const [area, setArea] = useState(""); // "" = todas
  const [base, setBase] = useState<Base>("fac");

  const clientes = useMemo(() => [...new Set(pptos.map((p) => p.cliente).filter((c): c is string => !!c))].sort(alfabetico), [pptos]);
  // Solo las áreas que tienen presupuestos.
  const areasUsadas = useMemo(() => areas.filter((a) => pptos.some((p) => p.areaId === a.id)), [areas, pptos]);
  const delCliente = useMemo(() => pptos.filter((p) => !cliente || p.cliente === cliente), [pptos, cliente]);
  const panel = useMemo(
    () => calcularPanel(delCliente.filter((p) => !area || p.areaId === area), facturas, base, mes, hoy),
    [delCliente, facturas, base, mes, hoy, area],
  );
  const porArea = useMemo(
    () => (area ? [] : areasUsadas.map((a) => ({ a, panel: calcularPanel(delCliente.filter((p) => p.areaId === a.id), facturas, base, mes, hoy) }))),
    [area, areasUsadas, delCliente, facturas, base, mes, hoy],
  );
  const b = BASES[base];
  const nombreArea = area ? areas.find((a) => a.id === area)?.nombre : "Todas las áreas";

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-end justify-between gap-3">
        <h1 className="text-xl font-semibold">Panel</h1>
        <div className="flex flex-wrap items-end gap-3">
          <label className="text-xs text-zinc-500">
            Mes
            <select className="input mt-1 block w-32" value={mes} onChange={(e) => setMes(e.target.value)}>
              {meses.map((m) => <option key={m} value={m}>{nombreMes(m)}</option>)}
            </select>
          </label>
          <label className="text-xs text-zinc-500">
            Cliente
            <select className="input mt-1 block w-48" value={cliente} onChange={(e) => setCliente(e.target.value)}>
              <option value="">Todos</option>
              {clientes.map((c) => <option key={c} value={c}>{c}</option>)}
            </select>
          </label>
          <div className="text-xs text-zinc-500">
            Contar ventas por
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
        </div>
      </div>
      <p className="-mt-2 text-xs text-zinc-500">{b.explicacion}</p>

      <nav className="flex flex-wrap gap-1 border-b border-zinc-200" role="tablist" aria-label="Área">
        {[{ id: "", nombre: "Todas las áreas" }, ...areasUsadas].map((a) => (
          <button
            key={a.id}
            type="button"
            role="tab"
            aria-selected={area === a.id}
            onClick={() => setArea(a.id)}
            className={`-mb-px border-b-2 px-3 py-2 text-sm ${area === a.id ? "border-zinc-900 font-semibold text-zinc-900" : "border-transparent text-zinc-500 hover:text-zinc-900"}`}
          >
            {a.nombre}
          </button>
        ))}
      </nav>

      <Numeros panel={panel} titulo={b.titulo} mes={mes} base={base} />

      {!area && porArea.length > 1 && (
        <section>
          <h2 className="mb-2 text-xs font-semibold uppercase tracking-wide text-zinc-500">Panel por área · {nombreMes(mes)}</h2>
          <div className="grid gap-3 md:grid-cols-2 xl:grid-cols-3">
            {porArea.map(({ a, panel: pa }) => (
              <div key={a.id} className="card">
                <div className="flex items-baseline justify-between gap-2">
                  <h3 className="font-semibold">{a.nombre}</h3>
                  <button type="button" className="text-xs text-zinc-500 underline hover:text-zinc-900" onClick={() => { setArea(a.id); scrollTo(0, 0); }}>
                    Ver panel →
                  </button>
                </div>
                <p className="mt-1 text-xs text-zinc-500">{b.titulo} en el mes</p>
                <p className="text-2xl font-bold tabular-nums">{pesos(pa.venta)}</p>
                <dl className="mt-2 grid grid-cols-[1fr_auto] gap-x-3 gap-y-1 text-sm">
                  <dt className="text-zinc-500">Pendiente de facturar</dt><dd className="text-right font-medium tabular-nums">{pesos(pa.aFacturar)}</dd>
                  <dt className="text-zinc-500">Sin cobrar</dt><dd className="text-right font-medium tabular-nums">{pesos(pa.aCobrar)}</dd>
                  <dt className="text-zinc-500">Enviados sin respuesta</dt>
                  <dd className={`text-right font-medium tabular-nums ${pa.sinRespuesta ? "text-red-700" : ""}`}>{pa.sinRespuesta}</dd>
                  <dt className="text-zinc-500">Tasa de aprobación</dt><dd className="text-right font-medium tabular-nums">{porcentaje(pa.tasa.pct)}</dd>
                  <dt className="text-zinc-500">Margen presupuestado</dt><dd className="text-right font-medium tabular-nums">{porcentaje(pa.margenPct)}</dd>
                  <dt className="text-zinc-500">Margen real</dt><dd className="text-right font-medium tabular-nums">{porcentaje(pa.margenRealPct)}</dd>
                </dl>
              </div>
            ))}
          </div>
        </section>
      )}

      <section className="card">
        <h2 className="text-xs font-semibold uppercase tracking-wide text-zinc-500">
          {b.titulo} por mes · últimos 12 meses · {nombreArea}{cliente ? ` · ${cliente}` : ""}
        </h2>
        <Grafico serie={panel.serie} />
      </section>

      <div className="grid gap-4 lg:grid-cols-2">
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
                </tr>
              </thead>
              <tbody>
                {panel.porCliente.map((c) => (
                  <tr key={c.cliente}>
                    <td className="td">{c.cliente}</td>
                    <td className="td whitespace-nowrap text-right tabular-nums">{pesos(c.venta)}</td>
                    <td className="td whitespace-nowrap text-right tabular-nums">{pesos(c.aFacturar)}</td>
                    <td className="td whitespace-nowrap text-right tabular-nums">{pesos(c.aCobrar)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          ) : (
            <p className="text-sm text-zinc-500">Nada para mostrar con estos filtros.</p>
          )}
        </section>
      </div>
    </div>
  );
}

function Tarjeta({ titulo, valor, detalle, alerta }: { titulo: string; valor: string; detalle: React.ReactNode; alerta?: boolean }) {
  return (
    <div className={`card ${alerta ? "border-red-300" : ""}`}>
      <p className="text-xs font-medium text-zinc-500">{titulo}</p>
      <p className={`mt-0.5 text-2xl font-bold tabular-nums ${alerta ? "text-red-700" : ""}`}>{valor}</p>
      <p className="mt-0.5 text-xs text-zinc-500">{detalle}</p>
    </div>
  );
}

function Numeros({ panel, titulo, mes, base }: { panel: Panel; titulo: string; mes: string; base: Base }) {
  const v = panel.variacionPct;
  return (
    <>
      <section className="grid gap-3 md:grid-cols-3" aria-label="Resumen del mes">
        <Tarjeta
          titulo={`${titulo} en ${nombreMes(mes)}`}
          valor={pesos(panel.venta)}
          detalle={
            <>
              {panel.cantidad} {panel.cantidad === 1 ? "presupuesto" : "presupuestos"}
              {v != null && (
                <> · <span className={v >= 0 ? "font-semibold text-green-700" : "font-semibold text-red-700"}>{v >= 0 ? "▲" : "▼"} {decimal(Math.abs(v))} %</span> vs. el mes anterior</>
              )}
              {base === "eje" && panel.sinFecha > 0 && <> · {panel.sinFecha} aprobados sin fecha de evento/certificación</>}
            </>
          }
        />
        <Tarjeta titulo="Pendiente de facturar" valor={pesos(panel.aFacturar)} detalle={`${panel.cantAFacturar} ${panel.cantAFacturar === 1 ? "presupuesto aprobado" : "presupuestos aprobados"} sin FC N°`} />
        <Tarjeta titulo="Facturado sin cobrar" valor={pesos(panel.aCobrar)} detalle={`${panel.cantACobrar} ${panel.cantACobrar === 1 ? "factura" : "facturas"} con pago pendiente`} />
      </section>
      <section className="grid gap-3 md:grid-cols-3" aria-label="Seguimiento">
        <Tarjeta
          titulo={`⚠ Enviados sin respuesta (${DIAS_SIN_RESPUESTA} días o más)`}
          valor={String(panel.sinRespuesta)}
          detalle={panel.sinRespuesta ? `${pesos(panel.sinRespuestaVenta)} de venta en juego · ver lista abajo` : "Ninguno"}
          alerta={panel.sinRespuesta > 0}
        />
        <Tarjeta
          titulo="Tasa de aprobación · últimos 3 meses"
          valor={porcentaje(panel.tasa.pct)}
          detalle={`${panel.tasa.aprobados} aprobados de ${panel.tasa.total} con respuesta (por fecha de elaboración)`}
        />
        <Tarjeta
          titulo="Margen de contribución del mes"
          valor={porcentaje(panel.margenPct)}
          detalle={`Margen real: ${porcentaje(panel.margenRealPct)}${panel.margenRealPct == null ? " (sin costos reales cargados)" : ""}`}
        />
      </section>
    </>
  );
}

function Enviados({ panel }: { panel: Panel }) {
  const router = useRouter();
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

/** Barras por mes (una sola serie), con el monto al pasar el mouse. */
function Grafico({ serie }: { serie: { mes: string; monto: number }[] }) {
  const [activo, setActivo] = useState<number | null>(null);
  const W = 1000, H = 240, izq = 48, abajo = 24, arriba = 18;
  const max = Math.max(...serie.map((s) => s.monto), 1) * 1.1;
  const alto = H - abajo - arriba;
  const paso = (W - izq) / serie.length;
  const ancho = Math.min(40, paso * 0.55);
  // Líneas de guía en números redondos.
  const bruto = max / 3;
  const potencia = 10 ** Math.floor(Math.log10(bruto));
  const guia = [1, 2, 5, 10].map((m) => m * potencia).find((g) => g >= bruto) ?? bruto;
  const guias = Array.from({ length: Math.floor(max / guia) + 1 }, (_, i) => i * guia);
  const y = (v: number) => arriba + alto - (v / max) * alto;
  const ultimo = serie.length - 1;

  if (serie.every((s) => !s.monto)) return <p className="py-8 text-center text-sm text-zinc-500">Todavía no hay ventas para mostrar con estos filtros.</p>;

  return (
    <div className="mt-2 overflow-x-auto">
    <div className="relative min-w-[640px]">
      <svg viewBox={`0 0 ${W} ${H}`} className="block h-auto w-full" role="img" aria-label={`Ventas por mes de ${nombreMes(serie[0].mes)} a ${nombreMes(serie[ultimo].mes)}`}>
        {guias.map((g) => (
          <g key={g}>
            <line x1={izq} x2={W} y1={y(g)} y2={y(g)} stroke="#ececec" />
            <text x={izq - 6} y={y(g) + 4} textAnchor="end" fontSize={11} fill="#71717a">{g ? millones(g) : "0"}</text>
          </g>
        ))}
        {serie.map((s, i) => {
          const x = izq + i * paso + (paso - ancho) / 2;
          const top = y(s.monto);
          const r = Math.min(4, ancho / 2, (arriba + alto - top) / 2);
          return (
            <g key={s.mes} onMouseEnter={() => setActivo(i)} onMouseLeave={() => setActivo(null)}>
              {s.monto > 0 && (
                <path
                  d={`M${x},${arriba + alto} V${top + r} Q${x},${top} ${x + r},${top} H${x + ancho - r} Q${x + ancho},${top} ${x + ancho},${top + r} V${arriba + alto} Z`}
                  fill={activo === i ? "#1d63b8" : "#257de0"}
                />
              )}
              {i === ultimo && s.monto > 0 && (
                <text x={x + ancho / 2} y={top - 6} textAnchor="middle" fontSize={11} fontWeight={600} fill="#18181b">{millones(s.monto)}</text>
              )}
              <text x={x + ancho / 2} y={H - 6} textAnchor="middle" fontSize={11} fill="#71717a">{nombreMes(s.mes)}</text>
              <rect x={izq + i * paso} y={arriba} width={paso} height={alto} fill="transparent" />
            </g>
          );
        })}
      </svg>
      {activo != null && (
        <div
          className="pointer-events-none absolute -translate-x-1/2 -translate-y-full whitespace-nowrap rounded-md bg-zinc-900 px-2 py-1 text-xs text-white"
          style={{ left: `${((izq + activo * paso + paso / 2) / W) * 100}%`, top: `${(y(serie[activo].monto) / H) * 100}%` }}
        >
          {nombreMes(serie[activo].mes)}: <b className="tabular-nums">{pesos(serie[activo].monto)}</b>
        </div>
      )}
    </div>
    </div>
  );
}
