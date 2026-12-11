/** Reglas de la pantalla Catálogo (conceptos, proveedores y clientes en una sola pestaña). */

export const PESTANAS = ["conceptos", "proveedores", "clientes"] as const;
export type Pestana = (typeof PESTANAS)[number];

/** Lo que va en la dirección: pestaña, búsqueda, filtro de área y qué se está editando. */
export type Estado = { tab: Pestana; q: string; area: string; editar: string };

export function leerEstado(sp: Record<string, string | string[] | undefined>): Estado {
  const uno = (k: string) => {
    const v = sp[k];
    return (Array.isArray(v) ? v[0] : v)?.trim() ?? "";
  };
  const tab = uno("tab") as Pestana;
  return { tab: PESTANAS.includes(tab) ? tab : "conceptos", q: uno("q"), area: uno("area"), editar: uno("editar") };
}

/** Link a la misma pantalla cambiando algo. Al cambiar de pestaña se limpia todo lo demás. */
export function urlCatalogo(actual: Estado, cambios: Partial<Estado>): string {
  const e: Estado = cambios.tab && cambios.tab !== actual.tab ? { tab: cambios.tab, q: "", area: "", editar: "" } : { ...actual, ...cambios };
  const p = new URLSearchParams();
  if (e.tab !== "conceptos") p.set("tab", e.tab);
  if (e.q) p.set("q", e.q);
  if (e.area) p.set("area", e.area);
  if (e.editar) p.set("editar", e.editar);
  const s = p.toString();
  return s ? `/catalogo?${s}` : "/catalogo";
}

const normalizar = (s: string | null | undefined) =>
  (s ?? "").normalize("NFD").replace(/[̀-ͯ]/g, "").toLowerCase();

/** ¿Alguno de los textos contiene la búsqueda? (sin importar tildes ni mayúsculas). Búsqueda vacía = todo. */
export function coincide(q: string, ...textos: (string | null | undefined)[]): boolean {
  const b = normalizar(q).trim();
  return !b || textos.some((t) => normalizar(t).includes(b));
}

/** Markup guardado como multiplicador (1,4) → "+40 %". */
export function textoMarkup(m: number | null): string | null {
  if (m == null) return null;
  const pct = Math.round((m - 1) * 1000) / 10;
  return `${pct >= 0 ? "+" : ""}${String(pct).replace(".", ",")} %`;
}
