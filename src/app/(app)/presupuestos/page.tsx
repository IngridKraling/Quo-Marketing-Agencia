import Link from "next/link";
import { Suspense } from "react";
import { createClient } from "@/lib/supabase/server";
import { costoReal, estaCongelado, lineaDesdeFila, paramsDeArea, resumenPresupuesto, type Estado } from "@/lib/presupuesto-calc";
import { parametros, tramos } from "@/lib/servicios/datos";
import { TablaPresupuestos, type FilaPresupuesto } from "@/components/tabla-presupuestos";

export default function Page() {
  return (
    <div className="space-y-4">
      <div className="flex items-center justify-between">
        <h1 className="text-xl font-semibold">Presupuestos</h1>
        <div className="flex items-center gap-4">
          <Link href="/papelera" className="text-sm text-zinc-500 hover:text-zinc-900">🗑 Papelera</Link>
          <Link href="/presupuestos/nuevo" className="btn">+ Nuevo presupuesto</Link>
        </div>
      </div>
      <Suspense fallback={<p className="text-sm text-zinc-500">Cargando…</p>}>
        <Listado />
      </Suspense>
    </div>
  );
}

/** Pendiente / en parte / facturado según cuántas filas de Facturación tienen FC N°. Sin filas (no aprobado): null. */
function estadoFacturacion(filas: { fc_numero: string | null }[]): FilaPresupuesto["facturacion"] {
  if (!filas.length) return null;
  const con = filas.filter((f) => !!f.fc_numero?.trim()).length;
  return con === filas.length ? "facturado" : con ? "parcial" : "pendiente";
}

async function Listado() {
  const supabase = await createClient();
  const [{ data, error }, params, listaTramos, { data: clientes }, { data: areas }] = await Promise.all([
    supabase
      .from("presupuestos")
      .select(
        "id, codigo, titulo, marca, responsable, estado, version, area_id, markup_tramo_fijo, fecha_elaboracion, fecha_evento, fecha_envio, fecha_certificacion, clientes(nombre), areas(nombre, color), presupuesto_lineas(*), presupuesto_facturas(fc_numero)",
      )
      .is("eliminado_at", null)
      .order("created_at", { ascending: false }),
    parametros(),
    tramos(),
    supabase.from("clientes").select("id, nombre"),
    supabase.from("areas").select("id, nombre, color"),
  ]);
  if (error) return <p className="text-red-700">{error.message}</p>;
  // Agregados (pedidos extra del cliente): antes de correr el SQL de agregados no hay columna y no se marca ninguno.
  const { data: agregados } = await supabase.from("presupuestos").select("id, agregado_de").not("agregado_de", "is", null);
  const originalDe = new Map((agregados ?? []).map((a) => [a.id as string, a.agregado_de as string]));
  // Costos cerrados (antes de correr su SQL no hay columna y no se marca ninguno).
  const { data: cerrados } = await supabase.from("presupuestos").select("id").not("costos_cerrados_at", "is", null);
  const costosCerrados = new Set((cerrados ?? []).map((c) => c.id as string));
  // Aunque no haya ninguno guardado, la tabla se muestra: puede haber uno nuevo a medias (sin guardar).

  // Los totales se calculan acá; filtrar y ordenar se hace en el navegador, sin volver a consultar.
  const filas: FilaPresupuesto[] = data.map((p) => {
    const lineas = (p.presupuesto_lineas as Parameters<typeof lineaDesdeFila>[0][]).map(lineaDesdeFila);
    const r = resumenPresupuesto(lineas, [], paramsDeArea(params, listaTramos, p.area_id, p.markup_tramo_fijo));
    const reales = lineas.map(costoReal).filter((x): x is number => x != null);
    return {
      id: p.id,
      codigo: p.codigo,
      titulo: p.titulo,
      cliente: (p.clientes as unknown as { nombre: string } | null)?.nombre ?? null,
      marca: p.marca,
      responsable: p.responsable,
      area: (p.areas as unknown as { nombre: string } | null)?.nombre ?? null,
      areaColor: (p.areas as unknown as { color: string | null } | null)?.color ?? null,
      estado: p.estado as Estado,
      version: p.version,
      fechaElaboracion: p.fecha_elaboracion,
      fechaEvento: p.fecha_evento,
      fechaEnvio: p.fecha_envio,
      costosCerrados: costosCerrados.has(p.id),
      fechaCertificacion: p.fecha_certificacion,
      costo: r.costo,
      margenPct: r.venta > 0 ? r.margenPct : null,
      venta: r.venta,
      costoReal: reales.length ? reales.reduce((s, x) => s + x, 0) : null,
      // Cancelado o rechazado: no está pendiente de facturar.
      facturacion:
        !estaCongelado(p.estado as Estado)
          ? null
          : estadoFacturacion((p.presupuesto_facturas as { fc_numero: string | null }[] | null) ?? []),
      agregadoDe: originalDe.get(p.id) ?? null,
    };
  });

  const nombres = {
    clientes: Object.fromEntries((clientes ?? []).map((c) => [c.id, c.nombre])),
    areas: Object.fromEntries((areas ?? []).map((a) => [a.id, a.nombre])),
    coloresArea: Object.fromEntries((areas ?? []).map((a) => [a.id, a.color as string | null])),
  };
  return <TablaPresupuestos filas={filas} nombres={nombres} />;
}
