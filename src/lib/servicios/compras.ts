import "server-only";
import type { LineaCompra, PresupuestoCompra } from "@/components/editor-compra";
import type { CuentaSigma } from "@/lib/compras";
import { costoLinea, lineaDesdeFila } from "@/lib/presupuesto-calc";
import { createClient } from "@/lib/supabase/server";
import { alfabetico } from "@/lib/opciones";

/** Lo que necesita el editor de una factura de compra: cuentas, áreas, presupuestos y proveedores. */
export async function datosCompras() {
  const supabase = await createClient();
  const [cuentas, areas, presupuestos, proveedores] = await Promise.all([
    supabase.from("cuentas_sigma").select("id, cuenta, subcuenta, nombre, area_id, activo").order("orden"),
    supabase.from("areas").select("id, nombre, prefijo").order("orden"),
    supabase.from("presupuestos").select("id, codigo, titulo, area_id").is("eliminado_at", null).order("created_at", { ascending: false }),
    supabase.from("proveedores").select("nombre").eq("activo", true),
  ]);
  return {
    error: cuentas.error?.message ?? null,
    cuentas: (cuentas.data ?? []) as CuentaSigma[],
    areas: (areas.data ?? []) as { id: string; nombre: string; prefijo: string }[],
    presupuestos: (presupuestos.data ?? []) as PresupuestoCompra[],
    proveedores: (proveedores.data ?? []).map((p) => p.nombre as string).sort(alfabetico),
  };
}

/** Líneas presupuestadas (con su costo) de varios presupuestos, agrupadas por presupuesto. */
export async function lineasDe(presupuestoIds: string[]): Promise<Record<string, LineaCompra[]>> {
  const ids = [...new Set(presupuestoIds)];
  if (!ids.length) return {};
  const supabase = await createClient();
  const { data } = await supabase.from("presupuesto_lineas").select("*").in("presupuesto_id", ids).order("orden");
  const res: Record<string, LineaCompra[]> = Object.fromEntries(ids.map((id) => [id, []]));
  for (const l of data ?? []) {
    if (l.presupuestada === false) continue;
    res[l.presupuesto_id as string].push({ id: l.id, concepto: String(l.concepto ?? ""), costo: costoLinea(lineaDesdeFila(l)) });
  }
  return res;
}
