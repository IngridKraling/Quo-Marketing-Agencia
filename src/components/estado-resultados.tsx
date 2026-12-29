import Link from "next/link";
import { eerrPorRubro, type LineaEerr } from "@/lib/compras";
import { decimal, fecha, pesos } from "@/lib/formato";

export type CompraImputada = { facturaId: string; proveedor: string; numero: string; fecha: string; descripcion: string; neto: number; lineaId: string | null; todo?: boolean; rubro?: string | null; estimado?: boolean };

const dif = (n: number, alReves = false) => {
  if (Math.abs(n) < 0.005) return <span className="text-zinc-400">—</span>;
  // En los costos, gastar más es malo (rojo); en venta y contribución, más es bueno (verde).
  const bueno = alReves ? n < 0 : n > 0;
  return <span className={bueno ? "text-green-700" : "text-red-700"}>{n > 0 ? "+" : "−"}{pesos(Math.abs(n))}</span>;
};

/**
 * Estado de resultados del presupuesto: lo presupuestado contra lo real. El costo real sale de las facturas de compra
 * (Compras); las líneas que todavía no tienen factura cuentan con lo presupuestado y quedan "pendientes".
 */
export function EstadoResultados({
  rubros,
  lineas,
  compras,
  ventaPresupuestada,
  ventaReal,
  impuestosPresupuestados,
}: {
  rubros: { id: string; nombre: string }[];
  lineas: LineaEerr[];
  compras: CompraImputada[];
  ventaPresupuestada: number;
  ventaReal: number | null;
  /** Impuestos sobre la venta (Ingresos Brutos, etc.) del presupuesto: en lo real, en proporción a lo facturado. */
  impuestosPresupuestados: number;
}) {
  const e = eerrPorRubro(lineas, compras.map((c) => ({ neto: c.neto, linea_id: c.lineaId, todo: c.todo, rubro: c.rubro })));
  const nombre = new Map(rubros.map((r) => [r.id, r.nombre]));
  const venta = ventaReal ?? ventaPresupuestada;
  const impP = impuestosPresupuestados;
  const impR = ventaPresupuestada ? (impP * venta) / ventaPresupuestada : 0;
  const contribP = ventaPresupuestada - e.costoPresupuestado - impP;
  const contribR = venta - e.costoReal - impR;
  const margen = (c: number, v: number) => (v ? (c / v) * 100 : 0);
  const concepto = new Map(lineas.map((l) => [l.id, l.concepto]));
  const rubroUsado = new Set(lineas.filter((l) => l.costo > 0).map((l) => l.rubroId));

  return (
    <section className="card space-y-3">
      <div>
        <h2 className="font-medium">Estado de resultados</h2>
        <p className="text-sm text-zinc-500">
          Lo real sale de las facturas cargadas en <Link className="underline" href="/compras">Compras</Link>.
          {e.pendientes > 0 && ` ${e.pendientes} ${e.pendientes === 1 ? "línea todavía no tiene" : "líneas todavía no tienen"} factura ni costo cargado: cuentan con lo presupuestado.`}
        </p>
      </div>
      <table className="w-full text-sm">
        <thead>
          <tr className="bg-zinc-50">
            <th className="th" />
            <th className="th text-right">Presupuestado</th>
            <th className="th text-right">Real</th>
            <th className="th text-right">Diferencia</th>
          </tr>
        </thead>
        <tbody className="tabular-nums">
          <tr>
            <td className="td font-medium">Venta <span className="font-normal text-zinc-400">{ventaReal == null ? "(todavía sin facturar)" : "(facturas de venta)"}</span></td>
            <td className="td text-right">{pesos(ventaPresupuestada)}</td>
            <td className="td text-right">{pesos(venta)}</td>
            <td className="td text-right">{dif(venta - ventaPresupuestada)}</td>
          </tr>
          {e.rubros.map((r) => (
            <tr key={r.rubroId ?? "sin"}>
              <td className="td pl-5">
                {(r.rubroId && nombre.get(r.rubroId)) || "Sin rubro"}
                {r.pendientes > 0 && <span className="ml-2 rounded-full bg-zinc-100 px-2 py-0.5 text-xs text-zinc-600">{r.pendientes} pendiente{r.pendientes > 1 ? "s" : ""}</span>}
              </td>
              <td className="td text-right">{pesos(r.presupuestado)}</td>
              <td className="td text-right">{pesos(r.real)}</td>
              <td className="td text-right">{dif(r.real - r.presupuestado, true)}</td>
            </tr>
          ))}
          {e.noPresupuestado > 0 && (
            <tr>
              <td className="td pl-5">No presupuestado</td>
              <td className="td text-right text-zinc-400">—</td>
              <td className="td text-right">{pesos(e.noPresupuestado)}</td>
              <td className="td text-right">{dif(e.noPresupuestado, true)}</td>
            </tr>
          )}
          <tr className="font-semibold">
            <td className="td">Costo total</td>
            <td className="td text-right">{pesos(e.costoPresupuestado)}</td>
            <td className="td text-right">{pesos(e.costoReal)}</td>
            <td className="td text-right">{dif(e.costoReal - e.costoPresupuestado, true)}</td>
          </tr>
          {impP > 0 && (
            <tr>
              <td className="td">Impuestos <span className="text-zinc-400">(sobre la venta)</span></td>
              <td className="td text-right">{pesos(impP)}</td>
              <td className="td text-right">{pesos(impR)}</td>
              <td className="td text-right">{dif(impR - impP, true)}</td>
            </tr>
          )}
          <tr className="font-semibold">
            <td className="td">Contribución</td>
            <td className="td text-right">{pesos(contribP)}</td>
            <td className="td text-right">{pesos(contribR)}</td>
            <td className="td text-right">{dif(contribR - contribP)}</td>
          </tr>
          <tr className="font-semibold">
            <td className="td">Margen</td>
            <td className="td text-right">{decimal(margen(contribP, ventaPresupuestada))} %</td>
            <td className="td text-right">{decimal(margen(contribR, venta))} %</td>
            <td className="td text-right font-normal">
              {(() => {
                const pp = margen(contribR, venta) - margen(contribP, ventaPresupuestada);
                return Math.abs(pp) < 0.05 ? <span className="text-zinc-400">—</span> : <span className={pp > 0 ? "text-green-700" : "text-red-700"}>{pp > 0 ? "+" : "−"}{decimal(Math.abs(pp))} pp</span>;
              })()}
            </td>
          </tr>
        </tbody>
      </table>

      {compras.length > 0 && (
        <details className="text-sm">
          <summary className="cursor-pointer text-zinc-600">Facturas de compra de este presupuesto ({compras.length} ítems · {pesos(e.conFactura)} neto)</summary>
          <table className="mt-2 w-full">
            <tbody>
              {compras.map((c, i) => (
                <tr key={i}>
                  <td className="td hidden sm:table-cell">{c.estimado ? "" : fecha(c.fecha)}</td>
                  <td className="td">
                    {c.estimado ? <Link className="hover:underline" href="/personal">{c.proveedor}</Link> : <Link className="hover:underline" href={`/compras/${c.facturaId}`}>{c.proveedor}</Link>}{" "}
                    <span className="text-xs text-zinc-500">{c.numero}</span>
                  </td>
                  <td className="td">
                    {c.descripcion}
                    <div className="text-xs text-zinc-500">
                      {c.lineaId ? concepto.get(c.lineaId) ?? "—" : c.rubro && rubroUsado.has(c.rubro) ? `${nombre.get(c.rubro) ?? "Rubro"} (repartido)` : c.todo ? "Todo el presupuesto (repartido)" : "No presupuestado"}
                    </div>
                  </td>
                  <td className="td text-right tabular-nums">{pesos(c.neto)}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </details>
      )}
    </section>
  );
}
