import Link from "next/link";
import { pesos } from "@/lib/formato";
import { estadoPeriodo, mesSiguiente, nombreMes, periodosDelMes, SEDES, textoHoras, type Sede } from "@/lib/personal";
import { datosLiquidacion } from "@/lib/servicios/personal";
import { sigmaConectado } from "@/lib/servicios/compras";
import { EmpezarPeriodo, Fijos, Periodo, SinIdentificar, SubirReporte } from "./liquidacion";

export async function TabLiquidacion({ clase, mes, sede, abrir }: { clase: "ayudantes" | "promotoras"; mes: string; sede: Sede; abrir: string }) {
  const esperados = clase === "promotoras" ? periodosDelMes("promotoras", mes) : [];
  const d = await datosLiquidacion(clase, sede, mes, esperados);
  const url = (cambios: Record<string, string>) => `/personal?${new URLSearchParams({ tab: clase, mes, sede, ...cambios })}`;
  const abiertos = d.periodos.filter((p) => !p.cerrado || p.id === abrir);
  const cerrados = d.periodos.filter((p) => p.cerrado && p.id !== abrir);
  const totalMes = d.periodos.map((p) => estadoPeriodo(p.personas, p.trabajos)).reduce((s, e) => ({ total: s.total + e.total, horas: s.horas }), { total: 0, horas: 0 });
  const horasMes = d.periodos.reduce((s, p) => s + p.trabajos.reduce((x, t) => x + t.horas, 0), 0);
  const unidad = clase === "ayudantes" ? "Semanas" : "Quincenas";

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center gap-3">
        <div className="flex items-center gap-2">
          <Link href={url({ mes: mesSiguiente(mes, -1) })} className="btn-sec px-2" aria-label="Mes anterior">‹</Link>
          <span className="min-w-36 text-center text-base font-semibold">{nombreMes(mes)}</span>
          <Link href={url({ mes: mesSiguiente(mes, 1) })} className="btn-sec px-2" aria-label="Mes siguiente">›</Link>
        </div>
        <div className="inline-flex overflow-hidden rounded-md border border-zinc-300 text-sm">
          {SEDES.map((s) => (
            <Link key={s.id} href={url({ sede: s.id })} className={`px-3 py-1.5 ${s.id === sede ? "bg-zinc-900 text-white" : "bg-white hover:bg-zinc-50"}`}>
              {s.nombre}
            </Link>
          ))}
        </div>
        {clase === "ayudantes" && (
          <div className="sm:ml-auto">
            <SubirReporte sede={sede} />
          </div>
        )}
      </div>

      {d.error && <p className="card text-sm text-red-700">Falta correr el SQL de Personal en Supabase ({d.error}).</p>}

      {d.sinIdentificar.length > 0 && <SinIdentificar nombres={d.sinIdentificar} personas={d.todas} sede={sede} />}

      {abiertos.map((p) => (
        <Periodo key={p.id} periodo={p} personas={d.personas} presupuestos={d.presupuestos} clientes={d.clientes} sigma={sigmaConectado()} />
      ))}

      {d.faltan.map((f) => (
        <div key={f.desde} className="card flex flex-wrap items-center gap-3">
          <b>{f.titulo}</b>
          <span className="text-sm text-zinc-500">Todavía no se cargó.</span>
          <EmpezarPeriodo clase={clase} sede={sede} desde={f.desde} />
        </div>
      ))}

      {!d.error && !d.periodos.length && !d.faltan.length && (
        <p className="card text-sm text-zinc-500">
          No hay semanas cargadas en {nombreMes(mes)}. Subí el reporte de Connecteam de la semana (Time Clock › Timesheets › Exportar) con el botón de arriba.
        </p>
      )}

      {clase === "ayudantes" && d.fijos.length > 0 && <Fijos fijos={d.fijos} sede={sede} mes={mes} factura={d.facturaFijos} sigma={sigmaConectado()} />}

      {cerrados.length > 0 && (
        <div className="space-y-2">
          <h2 className="font-medium">{unidad} anteriores de {nombreMes(mes).split(" ")[0]}</h2>
          <div className="overflow-x-auto rounded-lg border border-zinc-200 bg-white">
            <table className="w-full text-sm">
              <thead>
                <tr className="text-left text-xs text-zinc-500">
                  <th className="th">Período</th>
                  <th className="th text-right">Personas</th>
                  <th className="th text-right">Horas</th>
                  <th className="th text-right">Total</th>
                  <th className="th">Pagado con</th>
                  <th className="th">Factura Sigma</th>
                  <th className="th" />
                </tr>
              </thead>
              <tbody>
                {cerrados.map((p) => {
                  const e = estadoPeriodo(p.personas, p.trabajos);
                  const con = [...new Set(e.porPersona.filter((x) => x.pagado).map((x) => x.pago?.con).filter(Boolean))].join(" · ");
                  return (
                    <tr key={p.id} className="border-t border-zinc-100">
                      <td className="td">{p.titulo}</td>
                      <td className="td text-right">{p.personas.length}</td>
                      <td className="td text-right">{textoHoras(p.trabajos.reduce((s, t) => s + t.horas, 0))}</td>
                      <td className="td text-right">
                        <span className="rounded-md border border-emerald-200 bg-emerald-50 px-2 py-0.5 font-semibold text-emerald-800">✓ {pesos(e.total)}</span>
                      </td>
                      <td className="td">{con || "—"}</td>
                      <td className="td whitespace-nowrap">{p.factura?.numero ?? "—"}</td>
                      <td className="td text-right">
                        <Link href={url({ abrir: p.id })} className="text-zinc-500 underline hover:text-zinc-900">Ver</Link>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        </div>
      )}

      {d.periodos.length > 0 && (
        <p className="text-sm text-zinc-500">
          {nombreMes(mes)} · {SEDES.find((s) => s.id === sede)?.nombre}: <b>{textoHoras(horasMes)} · {pesos(totalMes.total)}</b>
        </p>
      )}
    </div>
  );
}
