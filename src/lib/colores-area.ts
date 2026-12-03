/**
 * Color de cada área: el mismo en las etiquetas (Conceptos, Presupuestos, Facturación) y en los gráficos del Panel.
 * Se elige en Configuración → Áreas. Si un área todavía no tiene, usa el de la paleta según su posición (A → Z).
 */
export const PALETA_AREAS = ["#257de0", "#f47230", "#00b894", "#f2a600", "#ee7fac", "#008a17", "#6a4ce2"];
export const SIN_COLOR = "#a1a1aa";

export const esColor = (c: string | null | undefined): c is string => !!c && /^#[0-9a-f]{6}$/i.test(c);

/** Color de un área de la lista (ordenada A → Z como en el resto de la app). */
export function colorDeArea(areas: { id: string; color?: string | null }[], id: string | null | undefined): string {
  const i = areas.findIndex((a) => a.id === id);
  if (i < 0) return SIN_COLOR;
  const c = areas[i].color;
  return esColor(c) ? c : (PALETA_AREAS[i] ?? SIN_COLOR);
}
