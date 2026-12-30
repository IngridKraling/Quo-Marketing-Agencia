import type { LineaInput } from "@/app/actions";

/** Una línea de un presupuesto anterior, con el cliente y el área del presupuesto. */
export type LineaHistorial = Omit<LineaInput, "id" | "orden_publicidad"> & {
  presupuestoId: string;
  clienteId: string | null;
  areaId: string | null;
  fecha: string | null;
};

export type Propuesta = {
  clave: string;
  concepto: string;
  rubroId: string | null;
  /** En cuántos de los presupuestos parecidos aparece. */
  veces: number;
  de: number;
  /** Se ofrece tildada: aparece en la mitad o más de los parecidos. */
  tildada: boolean;
  /** La línea de la última vez que se usó (proveedor, precio, cantidades…). */
  linea: Omit<LineaInput, "id">;
};

const normalizar = (s: string | null | undefined) => (s ?? "").normalize("NFD").replace(/[̀-ͯ]/g, "").trim().toLowerCase();
export const claveConcepto = (l: { concepto_id?: string | null; concepto?: string | null }) => l.concepto_id ?? `t:${normalizar(l.concepto)}`;

/**
 * Lo que suelen llevar los presupuestos parecidos: mismo cliente y área (si hay al menos 2); si no, misma área.
 * Devuelve cada concepto una vez, del más usado al menos usado, sin los que ya están en el presupuesto.
 */
export function proponer(
  historial: LineaHistorial[],
  { clienteId, areaId, presupuestoId, yaEstan }: { clienteId: string | null; areaId: string | null; presupuestoId?: string | null; yaEstan: Set<string> },
): { propuestas: Propuesta[]; parecidos: number; mismoCliente: boolean } {
  if (!areaId) return { propuestas: [], parecidos: 0, mismoCliente: false };
  const delArea = historial.filter((l) => l.areaId === areaId && l.presupuestoId !== presupuestoId);
  const delCliente = clienteId ? delArea.filter((l) => l.clienteId === clienteId) : [];
  const cuantos = (ls: LineaHistorial[]) => new Set(ls.map((l) => l.presupuestoId)).size;
  const mismoCliente = cuantos(delCliente) >= 2;
  const base = mismoCliente ? delCliente : delArea;
  const parecidos = cuantos(base);

  const porClave = new Map<string, { pptos: Set<string>; ultima: LineaHistorial }>();
  for (const l of base) {
    const k = claveConcepto(l);
    const x = porClave.get(k);
    if (!x) porClave.set(k, { pptos: new Set([l.presupuestoId]), ultima: l });
    else {
      x.pptos.add(l.presupuestoId);
      if ((l.fecha ?? "") > (x.ultima.fecha ?? "")) x.ultima = l;
    }
  }
  const propuestas = [...porClave.entries()]
    .filter(([k]) => !yaEstan.has(k))
    .map(([clave, { pptos, ultima }]) => {
      const { presupuestoId: _p, clienteId: _c, areaId: _a, fecha: _f, ...linea } = ultima;
      void _p; void _c; void _a; void _f;
      return { clave, concepto: ultima.concepto, rubroId: ultima.rubro_id ?? null, veces: pptos.size, de: parecidos, tildada: pptos.size * 2 >= parecidos, linea };
    })
    .sort((a, b) => b.veces - a.veces || a.concepto.localeCompare(b.concepto, "es"));
  return { propuestas, parecidos, mismoCliente };
}

/** Busca conceptos por nombre, proveedor o rubro (sin importar tildes ni mayúsculas); los que empiezan igual, primero. */
export function buscarConceptos<C extends { nombre: string; proveedor?: string | null }>(conceptos: C[], texto: string, rubroDe: (c: C) => string, max = 8): C[] {
  const t = normalizar(texto);
  if (!t) return [];
  const palabras = t.split(/\s+/);
  return conceptos
    .map((c) => ({ c, hay: normalizar(`${c.nombre} ${c.proveedor ?? ""} ${rubroDe(c)}`), nombre: normalizar(c.nombre) }))
    .filter((x) => palabras.every((p) => x.hay.includes(p)))
    .sort((a, b) => Number(b.nombre.startsWith(t)) - Number(a.nombre.startsWith(t)) || a.nombre.localeCompare(b.nombre, "es"))
    .slice(0, max)
    .map((x) => x.c);
}
