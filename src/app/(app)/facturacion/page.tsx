import { Suspense } from "react";
import { TablaFacturacion, type FilaFactura } from "@/components/tabla-facturacion";
import { createClient } from "@/lib/supabase/server";
import { estaCongelado, lineaDesdeFila, paramsDeArea, resumenPresupuesto, type Estado } from "@/lib/presupuesto-calc";
import { parametros, tramos } from "@/lib/servicios/datos";
import { juntarSumadas } from "@/lib/agregados";

export default function Page() {
  return (
    <div className="space-y-4">
      <div>
        <h1 className="text-xl font-semibold">Facturación</h1>
        <p className="text-sm text-zinc-500">
          Cada presupuesto aprobado aparece acá solo, con su área, detalle e importe neto. Cargá el período, la OC, el número de factura y si se
          envió y se pagó: con FC N° pasa a <b>Facturado</b>. Si el cliente manda la OC en partes, usá <b>Dividir</b>.
        </p>
      </div>
      <Suspense fallback={<p className="text-sm text-zinc-500">Cargando…</p>}>
        <Listado />
      </Suspense>
    </div>
  );
}

async function Listado() {
  const supabase = await createClient();
  const [{ data, error }, params, listaTramos] = await Promise.all([
    supabase
      .from("presupuesto_facturas")
      .select(
        "*, presupuestos!inner(id, codigo, titulo, marca, estado, area_id, fecha_elaboracion, aprobado_at, markup_tramo_fijo, clientes(nombre), areas(nombre, color), presupuesto_lineas(*))",
      )
      .is("presupuestos.eliminado_at", null)
      .order("orden"),
    parametros(),
    tramos(),
  ]);
  if (error) return <p className="text-red-700">{error.message}</p>;
  if (!data?.length) return <p className="card text-sm text-zinc-500">Todavía no hay presupuestos aprobados.</p>;

  // Venta total de cada presupuesto, para avisar si las partes no suman lo mismo.
  const ventas = new Map<string, number>();
  // Un presupuesto cancelado o rechazado no está pendiente de facturar: solo se muestra lo que ya tiene FC N°.
  const todas = data
    .filter((f) => {
      const estado = (f.presupuestos as unknown as { estado: Estado }).estado;
      // Sin FC: solo los aprobados (no los cancelados, rechazados ni los que se desaprobaron para editarlos).
      return !!f.fc_numero?.trim() || estaCongelado(estado);
    })
    .map((f) => {
    const p = f.presupuestos as unknown as {
      id: string;
      codigo: string | null;
      titulo: string;
      marca: string | null;
      estado: Estado;
      area_id: string | null;
      fecha_elaboracion: string | null;
      aprobado_at: string | null;
      markup_tramo_fijo: number | null;
      clientes: { nombre: string } | null;
      areas: { nombre: string; color: string | null } | null;
      presupuesto_lineas: Parameters<typeof lineaDesdeFila>[0][];
    };
    if (!ventas.has(p.id)) {
      ventas.set(p.id, resumenPresupuesto(p.presupuesto_lineas.map(lineaDesdeFila), [], paramsDeArea(params, listaTramos, p.area_id, p.markup_tramo_fijo)).venta);
    }
    return {
      id: f.id,
      orden: f.orden,
      presupuestoId: p.id,
      codigo: p.codigo,
      cliente: p.clientes?.nombre ?? null,
      marca: p.marca,
      titulo: p.titulo,
      area: p.areas?.nombre ?? null,
      areaColor: p.areas?.color ?? null,
      ventaPresupuesto: ventas.get(p.id)!,
      importe: Number(f.importe_neto),
      periodo: f.periodo ? String(f.periodo).slice(0, 7) : "",
      // No se puede facturar antes de que exista el presupuesto: el primer mes es el de su elaboración (o aprobación, si es antes).
      mesMinimo: [p.fecha_elaboracion, p.aprobado_at].filter((d): d is string => !!d).map((d) => String(d).slice(0, 7)).sort()[0] ?? null,
      oc: f.oc_numero ?? "",
      fc: f.fc_numero ?? "",
      fcEnviada: f.fc_enviada,
      pagada: f.pagada,
      comentarios: f.comentarios ?? "",
      ocPedidos: ((f.oc_pedidos as string[] | null) ?? []).map((d) => String(d).slice(0, 10)).sort(),
      // Agregado aprobado: su importe se suma a la fila del original (una sola OC y una sola FC).
      sumadaA: ((f as { sumada_a?: string | null }).sumada_a ?? null) as string | null,
    };
  });
  const filas: FilaFactura[] = juntarSumadas(todas);
  return <TablaFacturacion filas={filas} />;
}
