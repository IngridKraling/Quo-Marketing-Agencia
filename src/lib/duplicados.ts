/**
 * Claves para detectar cosas repetidas aunque estén escritas distinto (tildes, mayúsculas, puntos, plurales,
 * "S.A." / "SRL"…). Se usan para no dejar cargar dos veces lo mismo.
 */

const sinTildes = (s: string) => s.normalize("NFD").replace(/[̀-ͯ]/g, "").toLowerCase();

/** Concepto: sin tildes ni signos y en singular («Ploteos» = «ploteo», «Cartelería» = «carteleria»). */
export function claveConcepto(nombre: string): string {
  return (sinTildes(nombre).replace(/&/g, " y ").match(/[a-z0-9]+/g) ?? [])
    .map((p) => (p.length > 3 ? p.replace(/(es|s)$/, "") : p))
    .join("");
}

const FORMAS_LEGALES = new Set(["sa", "srl", "sas", "sacif", "saic", "saci", "sh", "sociedad", "anonima", "cia", "y"]);

/** Cliente o proveedor: sin tildes, signos ni la forma legal del final («PUKA-YANA S.A.» = «Puka Yana SA»). */
export function claveRazonSocial(nombre: string): string {
  // Iniciales sueltas se juntan («S. R. L.» → «srl», «C.C.U.» → «ccu»).
  const texto = sinTildes(nombre).replace(/\./g, " ").replace(/\b([a-z])\s+(?=[a-z]\b)/g, "$1");
  const palabras = texto.match(/[a-z0-9]+/g) ?? [];
  while (palabras.length > 1 && FORMAS_LEGALES.has(palabras.at(-1)!)) palabras.pop();
  return palabras.join("");
}

/** CUIT/DNI: solo los números (vacío si no tiene al menos 7). */
export function claveDocumento(doc: string | null | undefined): string {
  const d = (doc ?? "").replace(/\D/g, "");
  return d.length >= 7 && !/^0+$/.test(d) ? d : "";
}

/** El primero de la lista con la misma clave (sin contar el propio id). */
export function repetido<T extends { id: string }>(lista: T[], clave: string, claveDe: (x: T) => string, id?: string | null): T | null {
  if (!clave) return null;
  return lista.find((x) => x.id !== id && claveDe(x) === clave) ?? null;
}
