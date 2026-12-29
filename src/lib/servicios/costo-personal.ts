import "server-only";
import { createClient } from "@/lib/supabase/server";
import { precioDe, type Persona } from "@/lib/personal";

type Db = Awaited<ReturnType<typeof createClient>>;

/** Cuentas de la liquidación de personal (70005-1/2/5/6: HS AYUDANTES / HS PROMOTORAS). */
export const esCuentaPersonal = (c: { codigo: number | string; subcuenta: number | string | null }) =>
  Number(c.codigo) === 70005 && [1, 2, 5, 6].includes(Number(c.subcuenta));

/**
 * Para que las horas del personal cuenten en el costo real apenas se cargan:
 * - rubroPersonal: el rubro «Personal», donde va ese costo (repartido entre sus líneas).
 * - cuentasPersonal: las facturas de compra con esas cuentas son de personal (van a ese rubro).
 * - estimado: por presupuesto, lo imputado en períodos que todavía no tienen factura (horas × precio).
 *   Cuando se manda la factura del período, deja de estimarse y cuenta la factura (no se duplica).
 */
export async function costoPersonal(supabase: Db, presupuestoIds?: string[]) {
  let q = supabase.from("personal_trabajos").select("presupuesto_id, horas, personal(tipo, precio_hora), personal_periodos(factura_id)").not("presupuesto_id", "is", null);
  if (presupuestoIds) q = q.in("presupuesto_id", presupuestoIds.length ? presupuestoIds : ["00000000-0000-0000-0000-000000000000"]);
  const [{ data: rubros }, { data: cuentas }, trabajos] = await Promise.all([
    supabase.from("rubros").select("id, nombre"),
    supabase.from("cuentas_sigma").select("id, codigo, subcuenta"),
    q,
  ]);
  const rubroPersonal = (rubros ?? []).find((r) => String(r.nombre).trim().toLowerCase() === "personal")?.id as string | undefined;
  const cuentasPersonal = new Set((cuentas ?? []).filter(esCuentaPersonal).map((c) => c.id as string));
  const estimado = new Map<string, number>();
  for (const t of trabajos.error ? [] : (trabajos.data ?? [])) {
    const per = t.personal_periodos as unknown as { factura_id: string | null } | null;
    if (per?.factura_id) continue;
    const p = t.personal as unknown as Pick<Persona, "tipo" | "precio_hora"> | null;
    if (!p) continue;
    const id = t.presupuesto_id as string;
    estimado.set(id, Math.round(((estimado.get(id) ?? 0) + Number(t.horas) * precioDe(p)) * 100) / 100);
  }
  return { rubroPersonal: rubroPersonal ?? null, cuentasPersonal, estimado };
}
