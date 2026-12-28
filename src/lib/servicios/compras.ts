import "server-only";
import type { LineaCompra, PresupuestoCompra } from "@/components/editor-compra";
import type { CuentaSigma } from "@/lib/compras";
import { costoLinea, lineaDesdeFila } from "@/lib/presupuesto-calc";
import { createClient } from "@/lib/supabase/server";
import { alfabetico } from "@/lib/opciones";

/** Lo que necesita el editor de una factura de compra: cuentas, áreas, presupuestos y proveedores (los del Catálogo, con su código de Sigma). */
export async function datosCompras() {
  const supabase = await createClient();
  const [cuentas, areas, presupuestos, proveedores] = await Promise.all([
    supabase.from("cuentas_sigma").select("id, codigo, cuenta, subcuenta, nombre, area_id, activo").order("codigo").order("subcuenta", { nullsFirst: true }),
    supabase.from("areas").select("id, nombre, prefijo").order("orden"),
    supabase.from("presupuestos").select("*").is("eliminado_at", null).order("created_at", { ascending: false }),
    supabase.from("proveedores").select("*").eq("activo", true),
  ]);
  // Los del Catálogo; los traídos de Sigma tienen su código (si todavía no se corrió el SQL, sin código).
  const lista = (proveedores.data ?? []).map((p) => ({ nombre: p.nombre as string, codigo: (p.sigma_id as string | null | undefined) ?? null }));
  return {
    error: cuentas.error?.message ?? null,
    cuentas: (cuentas.data ?? []) as CuentaSigma[],
    areas: (areas.data ?? []) as { id: string; nombre: string; prefijo: string }[],
    presupuestos: (presupuestos.data ?? []).map((p) => ({
      id: p.id,
      codigo: p.codigo,
      titulo: p.titulo,
      area_id: p.area_id,
      costos_cerrados_at: (p.costos_cerrados_at as string | null | undefined) ?? null,
    })) as PresupuestoCompra[],
    proveedores: lista.sort((a, b) => alfabetico(a.nombre, b.nombre)),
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

/** Si están cargadas las variables de Sigma (para mostrar el botón de enviar). */
export const sigmaConectado = () => !!process.env.SIGMA_TOKEN && !!process.env.SIGMA_ID_CLIENTE;
