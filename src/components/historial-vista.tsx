"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useMemo, useState } from "react";
import { decimal, fecha, pesos } from "@/lib/formato";
import { resumenHistorial, type FilaHistorial } from "@/lib/historial";
import { alfabetico } from "@/lib/opciones";
import { ETIQUETA_ESTADO, estadoComercial, type Estado } from "@/lib/presupuesto-calc";

type Concepto = { id: string; nombre: string; rubro: string };
const COLORES = ["#257de0", "#f47230", "#00b894", "#f2a600", "#ee7fac", "#008a17", "#6a4ce2"];

/** Historial de precios de un concepto: resumen, gráfico por proveedor y todas las cotizaciones. */
export function HistorialVista({ conceptos, conceptoId, filas, hoy }: { conceptos: Concepto[]; conceptoId: string; filas: FilaHistorial[]; hoy: string }) {
  const router = useRouter();
  const [proveedor, setProveedor] = useState("");
  const proveedores = useMemo(() => [...new Set(filas.map((f) => f.proveedor ?? "Sin proveedor"))].sort(alfabetico), [filas]);
  const visibles = useMemo(() => filas.filter((f) => !proveedor || (f.proveedor ?? "Sin proveedor") === proveedor), [filas, proveedor]);
  const r = useMemo(() => resumenHistorial(visibles, hoy), [visibles, hoy]);
  const unidad = r.porM2 ? "por m²" : "por unidad";
  const valor = (f: FilaHistorial) => (r.porM2 ? f.costoM2 ?? f.costoUnitario : f.costoUnitario);
  const concepto = conceptos.find((c) => c.id === conceptoId);

  return (
    <div className="space-y-4">
      <div>
        <Link href="/conceptos" className="text-sm text-zinc-500 underline">← Conceptos</Link>
        <h1 className="mt-1 text-xl font-semibold">Historial de precios</h1>
        <p className="text-sm text-zinc-500">Cada vez que se cotizó un concepto: en qué presupuesto, a qué proveedor y a qué costo.</p>
      </div>

      <div className="card flex flex-wrap items-end gap-3">
        <label className="text-xs text-zinc-500">
          Concepto
          <select
            className="input mt-1 block w-80"
            value={conceptoId}
            onChange={(e) => { setProveedor(""); router.push(e.target.value ? `/historial?concepto=${e.target.value}` : "/historial"); }}
          >
            <option value="">— Elegir —</option>
            {conceptos.map((c) => <option key={c.id} value={c.id}>{c.nombre}{c.rubro ? ` (${c.rubro})` : ""}</option>)}
          </select>
        </label>
        {filas.length > 0 && (
          <label className="text-xs text-zinc-500">
            Proveedor
            <select className="input mt-1 block w-52" value={proveedor} onChange={(e) => setProveedor(e.target.value)}>
              <option value="">Todos</option>
              {proveedores.map((p) => <option key={p} value={p}>{p}</option>)}
            </select>
          </label>
        )}
      </div>

      {!conceptoId ? (
        <p className="card text-sm text-zinc-500">Elegí un concepto para ver su historial.</p>
      ) : !filas.length ? (
        <p className="card text-sm text-zinc-500">{concepto?.nombre ?? "Este concepto"} todavía no se cotizó en ningún presupuesto.</p>
      ) : (
        <>
          <section className="grid gap-3 sm:grid-cols-3">
            <div className="card">
              <p className="text-xs text-zinc-500">Último costo</p>
              <p className="text-2xl font-bold tabular-nums">{r.ultima ? pesos(valor(r.ultima)) : "—"} <span className="text-sm font-normal text-zinc-500">{unidad}</span></p>
              <p className="text-xs text-zinc-500">{r.ultima ? `${r.ultima.proveedor ?? "Sin proveedor"} · ${fecha(r.ultima.fecha)}` : ""}</p>
            </div>
            <div className="card">
              <p className="text-xs text-zinc-500">Más barato · últimos 6 meses</p>
              <p className="text-2xl font-bold tabular-nums">{r.masBarata ? pesos(valor(r.masBarata)) : "—"}</p>
              <p className="text-xs text-zinc-500">{r.masBarata ? `${r.masBarata.proveedor ?? "Sin proveedor"} · ${fecha(r.masBarata.fecha)}` : ""}</p>
            </div>
            <div className="card">
              <p className="text-xs text-zinc-500">Cómo cambió · últimos 6 meses</p>
              <p className={`text-2xl font-bold tabular-nums ${r.variacionPct == null ? "" : r.variacionPct > 0 ? "text-red-700" : r.variacionPct < 0 ? "text-green-700" : ""}`}>
                {r.variacionPct == null ? "—" : `${r.variacionPct > 0 ? "▲" : r.variacionPct < 0 ? "▼" : ""} ${decimal(Math.abs(r.variacionPct))} %`}
              </p>
              <p className="text-xs text-zinc-500">
                {r.variacionPct != null && r.primera && r.ultima
                  ? `${r.ultima.proveedor ?? "Sin proveedor"}: de ${pesos(valor(r.primera))} a ${pesos(valor(r.ultima))}`
                  : "hace falta más de una cotización del mismo proveedor"}
              </p>
            </div>
          </section>

          <section className="card">
            <h2 className="mb-1 text-xs font-semibold uppercase tracking-wide text-zinc-500">Costo {unidad} en el tiempo</h2>
            <Grafico filas={visibles} valor={valor} />
          </section>

          <section className="card overflow-x-auto p-0">
            <table className="w-full min-w-[900px]">
              <thead>
                <tr>
                  <th className="th">Fecha</th>
                  <th className="th">Presupuesto</th>
                  <th className="th">Proveedor</th>
                  <th className="th">Medidas</th>
                  <th className="th text-right">Cantidad</th>
                  <th className="th text-right">Costo por unidad</th>
                  {r.porM2 && <th className="th text-right">Costo por m²</th>}
                  <th className="th text-right">Markup</th>
                  <th className="th">Estado</th>
                </tr>
              </thead>
              <tbody>
                {r.filas.map((f, i) => (
                  <tr key={`${f.presupuestoId}-${i}`}>
                    <td className="td whitespace-nowrap">{fecha(f.fecha)}</td>
                    <td className="td">
                      <Link className="hover:underline" href={`/presupuestos/${f.presupuestoId}`}>{f.titulo}</Link>{" "}
                      <span className="font-mono text-xs text-zinc-500">{f.codigo}</span>
                    </td>
                    <td className="td">{f.proveedor ?? <span className="text-zinc-400">—</span>}</td>
                    <td className="td whitespace-nowrap">{f.base && f.altura ? `${decimal(f.base * 100)} × ${decimal(f.altura * 100)} cm` : "—"}</td>
                    <td className="td text-right tabular-nums">{f.cantidad == null ? "—" : decimal(f.cantidad)}</td>
                    <td className="td text-right tabular-nums">{pesos(f.costoUnitario)}</td>
                    {r.porM2 && <td className="td text-right tabular-nums">{f.costoM2 == null ? "—" : pesos(f.costoM2)}</td>}
                    <td className="td text-right tabular-nums">{f.markup == null ? "—" : `× ${decimal(f.markup)}`}</td>
                    <td className="td text-xs">{ETIQUETA_ESTADO[estadoComercial(f.estado as Estado)] ?? f.estado}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </section>
        </>
      )}
    </div>
  );
}

/** Una línea por proveedor (color fijo por proveedor, orden alfabético), con un punto por cotización. */
function Grafico({ filas, valor }: { filas: FilaHistorial[]; valor: (f: FilaHistorial) => number }) {
  const [activo, setActivo] = useState<number | null>(null);
  const puntos = [...filas].sort((a, b) => a.fecha.localeCompare(b.fecha));
  const nombres = [...new Set(puntos.map((f) => f.proveedor ?? "Sin proveedor"))].sort(alfabetico);
  const color = (n: string) => COLORES[nombres.indexOf(n) % COLORES.length];
  if (!puntos.length) return null;
  const W = 900, H = 220, izq = 80, der = 20, arriba = 16, abajo = 28;
  const t = (f: FilaHistorial) => Date.parse(f.fecha);
  const t0 = t(puntos[0]), t1 = Math.max(t(puntos[puntos.length - 1]), t0 + 864e5);
  const vals = puntos.map(valor);
  const vMin = Math.min(...vals) * 0.9, vMax = Math.max(...vals) * 1.1;
  const x = (f: FilaHistorial) => izq + ((t(f) - t0) / (t1 - t0)) * (W - izq - der);
  const y = (v: number) => arriba + (1 - (v - vMin) / (vMax - vMin || 1)) * (H - arriba - abajo);
  const guias = [vMin, (vMin + vMax) / 2, vMax];
  const etiqueta = (iso: string) => `${iso.slice(8, 10)}/${iso.slice(5, 7)}/${iso.slice(2, 4)}`;

  return (
    <div className="overflow-x-auto">
      {nombres.length > 1 && (
        <ul className="mb-1 flex flex-wrap gap-x-4 gap-y-1 text-xs text-zinc-600">
          {nombres.map((n) => (
            <li key={n} className="flex items-center gap-1.5"><span className="inline-block size-2.5 rounded-sm" style={{ background: color(n) }} aria-hidden />{n}</li>
          ))}
        </ul>
      )}
      <div className="relative min-w-[600px]">
        <svg viewBox={`0 0 ${W} ${H}`} className="block h-auto w-full" role="img" aria-label="Costo por cotización en el tiempo, por proveedor">
          {guias.map((g) => (
            <g key={g}>
              <line x1={izq} x2={W - der} y1={y(g)} y2={y(g)} stroke="#ececec" />
              <text x={izq - 8} y={y(g) + 4} textAnchor="end" fontSize={11} fill="#71717a">{pesos(Math.round(g))}</text>
            </g>
          ))}
          {nombres.map((n) => {
            const delProv = puntos.filter((f) => (f.proveedor ?? "Sin proveedor") === n);
            return (
              <g key={n}>
                {delProv.length > 1 && <polyline fill="none" stroke={color(n)} strokeWidth={2} points={delProv.map((f) => `${x(f)},${y(valor(f))}`).join(" ")} />}
                {delProv.map((f) => {
                  const i = puntos.indexOf(f);
                  return (
                    <circle key={i} cx={x(f)} cy={y(valor(f))} r={activo === i ? 7 : 5} fill={color(n)} stroke="#fff" strokeWidth={2}
                      onMouseEnter={() => setActivo(i)} onMouseLeave={() => setActivo(null)} />
                  );
                })}
              </g>
            );
          })}
          <text x={izq} y={H - 6} fontSize={11} fill="#71717a">{etiqueta(puntos[0].fecha)}</text>
          <text x={W - der} y={H - 6} fontSize={11} fill="#71717a" textAnchor="end">{etiqueta(puntos[puntos.length - 1].fecha)}</text>
        </svg>
        {activo != null && puntos[activo] && (
          <div
            className="pointer-events-none absolute z-10 whitespace-nowrap rounded-md bg-zinc-900 px-2.5 py-1.5 text-xs text-white shadow"
            style={{
              left: `${(x(puntos[activo]) / W) * 100}%`,
              top: `${(y(valor(puntos[activo])) / H) * 100}%`,
              transform: x(puntos[activo]) > W / 2 ? "translate(calc(-100% - 10px), -50%)" : "translate(10px, -50%)",
            }}
          >
            <p className="font-semibold">{puntos[activo].proveedor ?? "Sin proveedor"} · {fecha(puntos[activo].fecha)}</p>
            <p className="tabular-nums">{pesos(valor(puntos[activo]))}</p>
            <p className="text-zinc-300">{puntos[activo].codigo}</p>
          </div>
        )}
      </div>
    </div>
  );
}
