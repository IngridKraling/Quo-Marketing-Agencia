/**
 * Agregados: pedidos extra del cliente sobre un presupuesto ya enviado o aprobado. Son presupuestos aparte, con el
 * ID del original + "-A1", "-A2"…; al aprobarse, su fila de Facturación se suma a la del original (sumada_a).
 */

/** Siguiente ID de agregado: "TM-ARCA-002" con ["TM-ARCA-002-A1"] → "TM-ARCA-002-A2". */
export function codigoAgregado(codigoOriginal: string, existentes: (string | null)[]) {
  const prefijo = `${codigoOriginal}-A`;
  const usados = existentes
    .filter((c): c is string => !!c && c.startsWith(prefijo))
    .map((c) => Number(c.slice(prefijo.length)))
    .filter((n) => Number.isInteger(n) && n > 0);
  return `${prefijo}${Math.max(0, ...usados) + 1}`;
}

/** Lo que se suma a una fila de Facturación: un agregado aprobado. */
export type Sumado = { presupuestoId: string; codigo: string | null; titulo: string; importe: number };

/**
 * Junta en la fila del original las filas de agregados que se le sumaron (sumadaA). Las que apuntan a una fila que no
 * está en la lista (por ejemplo, el original se desaprobó) quedan como filas aparte.
 */
export function juntarSumadas<T extends { id: string; sumadaA?: string | null; presupuestoId: string; codigo: string | null; titulo: string; importe: number }>(
  filas: T[],
): (T & { sumados: Sumado[] })[] {
  const ids = new Set(filas.map((f) => f.id));
  const esSumada = (f: T) => !!f.sumadaA && f.sumadaA !== f.id && ids.has(f.sumadaA);
  const porDestino = new Map<string, Sumado[]>();
  for (const f of filas.filter(esSumada)) {
    const lista = porDestino.get(f.sumadaA!) ?? [];
    lista.push({ presupuestoId: f.presupuestoId, codigo: f.codigo, titulo: f.titulo, importe: f.importe });
    porDestino.set(f.sumadaA!, lista);
  }
  return filas.filter((f) => !esSumada(f)).map((f) => ({ ...f, sumados: porDestino.get(f.id) ?? [] }));
}

/** Importe de la fila más lo de sus agregados. */
export const importeConSumados = (f: { importe: number; sumados?: Sumado[] }) =>
  Math.round((f.importe + (f.sumados ?? []).reduce((s, x) => s + x.importe, 0)) * 100) / 100;
