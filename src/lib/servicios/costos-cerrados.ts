import "server-only";
import type { createClient } from "@/lib/supabase/server";

type Db = Awaited<ReturnType<typeof createClient>>;

/**
 * Mensaje de error si alguno de los presupuestos nuevos (los que no estaban antes) tiene los costos cerrados.
 * Lo que ya estaba imputado se puede seguir guardando igual.
 */
export async function errorCostosCerrados(supabase: Db, nuevos: (string | null)[], antes: (string | null)[] = []): Promise<string | null> {
  const ya = new Set(antes);
  const ids = [...new Set(nuevos.filter((x): x is string => !!x && !ya.has(x)))];
  if (!ids.length) return null;
  const { data, error } = await supabase.from("presupuestos").select("codigo, costos_cerrados_at").in("id", ids);
  if (error) return null; // sin el SQL de «cerrar costos», no se controla
  const cerrados = (data ?? []).filter((p) => p.costos_cerrados_at).map((p) => p.codigo as string);
  return cerrados.length ? `${cerrados.join(", ")} tiene los costos cerrados: no se le pueden cargar más costos (se puede reabrir desde sus Costos reales).` : null;
}
