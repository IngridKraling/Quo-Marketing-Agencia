/**
 * Unir los proveedores cargados a mano con los de Sigma por el nombre. Funciones puras.
 */

/** Palabras que no ayudan a comparar: tipos de sociedad y conectores. */
const SOBRAN = new Set(["sa", "srl", "sas", "sh", "sdeh", "de", "del", "la", "las", "los", "el", "y", "e", "sociedad", "anonima", "hecho", "responsabilidad", "limitada"]);

/** Palabras del nombre, sin tildes, mayúsculas, puntos ni tipo de sociedad: "FC GRAFICA S. A. S." → ["fc", "grafica"]. */
export function palabras(nombre: string): string[] {
  const limpio = nombre
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .toLowerCase()
    // "S. R. L." / "S.A.S." → "srl" / "sas"
    .replace(/\b([a-z])\.\s*(?=[a-z]\b\.?)/g, "$1")
    .replace(/[^a-z0-9]+/g, " ");
  return [...new Set(limpio.split(" ").filter((p) => p && !SOBRAN.has(p)))];
}

const contiene = (a: string[], b: string[]) => b.every((p) => a.includes(p));

/**
 * El proveedor de Sigma que es el mismo que uno cargado a mano: mismas palabras en cualquier orden
 * ("Walter Rodolfo Martinez" = "MARTINEZ WALTER RODOLFO"), o unas contenidas en las otras si son al menos dos
 * ("Walter Hahn" ⊂ "WALTER FEDERICO HAHN"). Solo si hay uno solo; si hay dudas, null (se une a mano).
 */
export function buscarParecido<T extends { nombre: string }>(nombre: string, candidatos: T[]): T | null {
  const mias = palabras(nombre);
  if (!mias.length) return null;
  const iguales = candidatos.filter((c) => {
    const otras = palabras(c.nombre);
    return otras.length === mias.length && contiene(otras, mias);
  });
  if (iguales.length) return iguales.length === 1 ? iguales[0] : null;
  const parecidos = candidatos.filter((c) => {
    const otras = palabras(c.nombre);
    return Math.min(otras.length, mias.length) >= 2 && (contiene(otras, mias) || contiene(mias, otras));
  });
  return parecidos.length === 1 ? parecidos[0] : null;
}
