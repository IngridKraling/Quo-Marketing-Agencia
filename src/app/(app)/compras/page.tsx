import Link from "next/link";
import { Suspense } from "react";
import { createClient } from "@/lib/supabase/server";
import { estadoPago, itemSinAsignar, signo, totalesCompra, type CuentaSigma, type CuotaCompra } from "@/lib/compras";
import { fecha, hoy, pesos } from "@/lib/formato";

export default function Page({ searchParams }: PageProps<"/compras">) {
  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-start justify-between gap-2">
        <div>
          <h1 className="text-xl font-semibold">Compras</h1>
          <p className="text-sm text-zinc-500">
            Las facturas de los proveedores, cargadas como en Sigma y enviadas a Sigma. Cada fila lleva su cuenta y a qué presupuesto pertenece: así se
            arma lo real de cada presupuesto (en <b>Costos reales</b>).
          </p>
        </div>
        <Link className="btn" href="/compras/nueva">+ Nueva factura</Link>
      </div>
      <Suspense fallback={<p className="text-sm text-zinc-500">Cargando…</p>}>
        <Listado searchParams={searchParams} />
      </Suspense>
    </div>
  );
}

const FILTROS = [
  { id: "todas", texto: "Todas", clase: "bg-zinc-100 text-zinc-800", activo: "bg-zinc-900 text-white" },
  { id: "sin_asignar", texto: "⚠ Sin asignar", clase: "bg-amber-100 text-amber-900", activo: "bg-amber-600 text-white" },
  { id: "impagas", texto: "Impagas", clase: "bg-red-50 text-red-800", activo: "bg-red-700 text-white" },
  { id: "por_vencer", texto: "Por vencer", clase: "bg-zinc-100 text-zinc-800", activo: "bg-zinc-900 text-white" },
  { id: "sin_enviar", texto: "Sin enviar a Sigma", clase: "bg-blue-50 text-blue-800", activo: "bg-blue-700 text-white" },
] as const;
type Filtro = (typeof FILTROS)[number]["id"];

async function Listado({ searchParams }: { searchParams: Promise<Record<string, string | string[] | undefined>> }) {
  const ver = String((await searchParams).ver ?? "todas") as Filtro;
  const supabase = await createClient();
  const [{ data, error }, cuentas, ag] = await Promise.all([
    supabase
      .from("facturas_compra")
      .select("id, proveedor_nombre, tipo, numero, fecha, sigma_estado, facturas_compra_items(cuenta_id, neto, imp, presupuesto_id, destino, presupuestos(codigo)), facturas_compra_cuotas(*)")
      .order("fecha", { ascending: false })
      .order("created_at", { ascending: false }),
    supabase.from("cuentas_sigma").select("id, codigo, cuenta, subcuenta, nombre, area_id"),
    supabase.from("areas").select("id").eq("prefijo", "AG").maybeSingle(),
  ]);
  if (error) return <p className="card text-sm text-red-700">Falta correr el SQL de Compras en Supabase ({error.message}).</p>;

  const mapa = new Map((cuentas.data as CuentaSigma[]).map((c) => [c.id, c]));
  const dia = hoy();
  const filas = (data ?? []).map((f) => {
    const items = f.facturas_compra_items as unknown as { cuenta_id: string | null; neto: number; imp: string; presupuesto_id: string | null; destino: string | null; presupuestos: { codigo: string | null } | null }[];
    const cuotas = (f.facturas_compra_cuotas as CuotaCompra[]).map((c) => ({ ...c, importe: Number(c.importe) }));
    return {
      ...f,
      total: signo(f.tipo) * totalesCompra(items).total,
      sinAsignar: items.filter((i) => itemSinAsignar(i, mapa, ag.data?.id ?? null)).length,
      presupuestos: [...new Set(items.map((i) => i.presupuestos?.codigo).filter(Boolean))] as string[],
      agencia: items.some((i) => i.cuenta_id && mapa.get(i.cuenta_id)?.area_id === ag.data?.id),
      pago: estadoPago(cuotas, dia),
      cuotas: cuotas.length,
    };
  });
  const cuenta: Record<Filtro, (f: (typeof filas)[number]) => boolean> = {
    todas: () => true,
    sin_asignar: (f) => f.sinAsignar > 0,
    impagas: (f) => f.pago.tipo !== "pagada",
    por_vencer: (f) => f.pago.tipo === "por_vencer" || f.pago.tipo === "vencida",
    sin_enviar: (f) => f.sigma_estado !== "enviada",
  };
  const visibles = filas.filter(cuenta[ver] ?? cuenta.todas);

  return (
    <section className="card space-y-3">
      <div className="flex flex-wrap gap-2">
        {FILTROS.map((x) => (
          <Link
            key={x.id}
            href={x.id === "todas" ? "/compras" : `/compras?ver=${x.id}`}
            className={`rounded-full px-3 py-1 text-sm font-medium ${ver === x.id ? x.activo : x.clase}`}
          >
            {x.texto}{x.id !== "todas" && ` (${filas.filter(cuenta[x.id]).length})`}
          </Link>
        ))}
      </div>
      {!visibles.length ? (
        <p className="text-sm text-zinc-500">{filas.length ? "No hay facturas con este filtro." : "Todavía no se cargó ninguna factura de compra."}</p>
      ) : (
        <table className="w-full text-sm">
          <thead>
            <tr className="bg-zinc-50">
              <th className="th">Proveedor · N°</th>
              <th className="th hidden sm:table-cell">Fecha</th>
              <th className="th hidden md:table-cell">Para</th>
              <th className="th text-right">Total</th>
              <th className="th">Estado</th>
              <th className="th">Sigma</th>
            </tr>
          </thead>
          <tbody>
            {visibles.map((f) => (
              <tr key={f.id} className="hover:bg-zinc-50">
                <td className="td">
                  <Link href={`/compras/${f.id}`} className="font-medium hover:underline">{f.proveedor_nombre}</Link>
                  <div className="text-xs text-zinc-500">{f.tipo} {f.numero}<span className="sm:hidden"> · {fecha(f.fecha)}</span></div>
                </td>
                <td className="td hidden sm:table-cell">{fecha(f.fecha)}</td>
                <td className="td hidden text-xs text-zinc-600 md:table-cell">
                  {[...f.presupuestos, ...(f.agencia ? ["🏢 Agencia"] : [])].join(" · ") || "—"}
                </td>
                <td className="td text-right tabular-nums">{pesos(f.total)}</td>
                <td className="td">
                  <div className="flex flex-wrap gap-1">
                    {f.sinAsignar > 0 && <Chip clase="bg-amber-100 text-amber-900">Sin asignar</Chip>}
                    <ChipPago pago={f.pago} cuotas={f.cuotas} />
                  </div>
                </td>
                <td className="td">
                  {f.sigma_estado === "enviada" ? (
                    <Chip clase="bg-green-100 text-green-800">Enviada</Chip>
                  ) : f.sigma_estado === "error" ? (
                    <Chip clase="bg-red-100 text-red-800">Error</Chip>
                  ) : (
                    <Chip clase="bg-zinc-100 text-zinc-600">Sin enviar</Chip>
                  )}
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      )}
    </section>
  );
}

const Chip = ({ clase, children }: { clase: string; children: React.ReactNode }) => (
  <span className={`rounded-full px-2 py-0.5 text-xs font-medium ${clase}`}>{children}</span>
);

function ChipPago({ pago, cuotas }: { pago: ReturnType<typeof estadoPago>; cuotas: number }) {
  const cuota = cuotas > 1 && pago.proxima ? `Cuota ${pago.proxima.numero}: ` : "";
  if (pago.tipo === "pagada") return <Chip clase="bg-green-100 text-green-800">Pagada</Chip>;
  if (pago.tipo === "vencida") return <Chip clase="bg-red-100 text-red-800">{cuota}vencida hace {-pago.dias!} {pago.dias === -1 ? "día" : "días"}</Chip>;
  if (pago.tipo === "por_vencer")
    return <Chip clase="bg-red-50 text-red-800">{cuota}{pago.dias === 0 ? "vence hoy" : `vence en ${pago.dias} ${pago.dias === 1 ? "día" : "días"}`}</Chip>;
  return <Chip clase="bg-zinc-100 text-zinc-700">{pago.proxima?.vencimiento ? `${cuota}vence el ${fecha(pago.proxima.vencimiento)}` : "Impaga"}</Chip>;
}
