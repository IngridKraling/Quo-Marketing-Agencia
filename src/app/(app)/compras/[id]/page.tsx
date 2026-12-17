import { notFound } from "next/navigation";
import { Suspense } from "react";
import { EditorCompra } from "@/components/editor-compra";
import { createClient } from "@/lib/supabase/server";
import { datosCompras, lineasDe } from "@/lib/servicios/compras";

export default function Page({ params }: PageProps<"/compras/[id]">) {
  return (
    <div className="space-y-4">
      <h1 className="text-xl font-semibold">Factura de compra</h1>
      <Suspense fallback={<p className="text-sm text-zinc-500">Cargando…</p>}>
        <Contenido params={params} />
      </Suspense>
    </div>
  );
}

async function Contenido({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const supabase = await createClient();
  const [d, { data: f }] = await Promise.all([
    datosCompras(),
    supabase.from("facturas_compra").select("*, facturas_compra_items(*), facturas_compra_cuotas(*)").eq("id", id).maybeSingle(),
  ]);
  if (!f) notFound();
  const items = (f.facturas_compra_items as Record<string, unknown>[]).sort((a, b) => Number(a.orden) - Number(b.orden));
  const cuotas = (f.facturas_compra_cuotas as Record<string, unknown>[]).sort((a, b) => Number(a.numero) - Number(b.numero));
  const s = (v: unknown) => (v == null ? null : String(v));
  const lineas = await lineasDe(items.map((i) => i.presupuesto_id as string | null).filter((x): x is string => !!x));

  return (
    <EditorCompra
      inicial={{
        id: f.id,
        proveedor_nombre: f.proveedor_nombre,
        tipo: f.tipo,
        numero: f.numero,
        fecha: f.fecha,
        percepciones: Number(f.percepciones),
        observaciones: f.observaciones,
        items: items.map((i) => ({
          cuenta_id: s(i.cuenta_id),
          descripcion: String(i.descripcion ?? ""),
          neto: Number(i.neto),
          iva_pct: Number(i.iva_pct),
          presupuesto_id: s(i.presupuesto_id),
          linea_id: s(i.linea_id),
        })),
        cuotas: cuotas.length
          ? cuotas.map((c) => ({ numero: Number(c.numero), vencimiento: s(c.vencimiento), importe: Number(c.importe), pagada: !!c.pagada, fecha_pago: s(c.fecha_pago) }))
          : [{ numero: 1, vencimiento: null, importe: 0, pagada: false, fecha_pago: null }],
      }}
      cuentas={d.cuentas}
      areas={d.areas}
      presupuestos={d.presupuestos}
      proveedores={d.proveedores}
      lineasIniciales={lineas}
    />
  );
}
