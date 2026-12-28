import { pesos } from "@/lib/formato";
import { nombreMes } from "@/lib/panel";
import { textoHoras } from "@/lib/personal";

/** Activaciones estándar de un cliente en un mes: costo (horas de Personal) y venta (lo facturado en Sigma sin presupuesto). */
export type PanelActivacion = { mes: string; clienteId: string; cliente: string; horas: number; costo: number; venta: number | null };

/** Cuadro del Panel: activaciones estándar del mes por cliente (no tienen presupuesto en la app). */
export function ActivacionesEstandar({ filas, mes, ventaConectada }: { filas: PanelActivacion[]; mes: string; ventaConectada: boolean }) {
  const delMes = filas.filter((f) => f.mes === mes).sort((a, b) => b.costo - a.costo);
  if (!delMes.length) return null;
  const suma = (k: "horas" | "costo") => delMes.reduce((s, f) => s + f[k], 0);
  const ventaTotal = delMes.reduce((s, f) => s + (f.venta ?? 0), 0);
  const ganancia = (f: { venta: number | null; costo: number }) => (f.venta ? f.venta - f.costo : null);
  const pct = (g: number | null, v: number | null) => (g != null && v ? `${Math.round((g / v) * 100)}%` : "");
  const totalG = ventaTotal ? ventaTotal - suma("costo") : null;
  return (
    <section className="card overflow-x-auto">
      <h2 className="mb-1 text-xs font-semibold uppercase tracking-wide text-zinc-500">Activaciones estándar · {nombreMes(mes)}</h2>
      <p className="mb-2 text-xs text-zinc-500">
        Costo: las horas cargadas en Personal (cuando se manda la factura de la semana). Venta: lo facturado en Sigma a ese cliente que no es de ningún presupuesto de la app.
      </p>
      <table className="w-full">
        <thead>
          <tr>
            <th className="th">Cliente</th>
            <th className="th text-right">Horas</th>
            <th className="th text-right">Venta (Sigma)</th>
            <th className="th text-right">Costo</th>
            <th className="th text-right">Ganancia</th>
            <th className="th text-right">%</th>
          </tr>
        </thead>
        <tbody>
          {delMes.map((f) => {
            const g = ganancia(f);
            return (
              <tr key={f.clienteId}>
                <td className="td">{f.cliente}</td>
                <td className="td text-right tabular-nums">{textoHoras(f.horas)}</td>
                <td className="td text-right tabular-nums">{f.venta ? pesos(f.venta) : <span className="text-amber-700">{ventaConectada ? "sin facturar" : "—"}</span>}</td>
                <td className="td text-right tabular-nums">{pesos(f.costo)}</td>
                <td className={`td text-right font-semibold tabular-nums ${g == null ? "text-zinc-400" : g >= 0 ? "text-green-700" : "text-red-700"}`}>{g == null ? "—" : pesos(g)}</td>
                <td className="td text-right tabular-nums">{pct(g, f.venta)}</td>
              </tr>
            );
          })}
          <tr className="font-semibold">
            <td className="td border-t-2 border-zinc-300">Total</td>
            <td className="td border-t-2 border-zinc-300 text-right tabular-nums">{textoHoras(suma("horas"))}</td>
            <td className="td border-t-2 border-zinc-300 text-right tabular-nums">{ventaTotal ? pesos(ventaTotal) : "—"}</td>
            <td className="td border-t-2 border-zinc-300 text-right tabular-nums">{pesos(suma("costo"))}</td>
            <td className={`td border-t-2 border-zinc-300 text-right tabular-nums ${totalG == null ? "" : totalG >= 0 ? "text-green-700" : "text-red-700"}`}>{totalG == null ? "—" : pesos(totalG)}</td>
            <td className="td border-t-2 border-zinc-300 text-right tabular-nums">{pct(totalG, ventaTotal)}</td>
          </tr>
        </tbody>
      </table>
      {!ventaConectada && <p className="mt-2 text-xs text-zinc-500">La venta desde Sigma todavía no está conectada: por ahora se ve solo el costo.</p>}
    </section>
  );
}
