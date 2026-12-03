/**
 * Emisoras (Plan de medios) y soportes (Vía pública) de cada proveedor. Se cargan en Proveedores, sin precios:
 * en la orden de publicidad o en el presupuesto se elige la emisora o el soporte y se completan el proveedor y los datos.
 */
export type ClaseMedio = "emisora" | "soporte";

export type MedioProveedor = {
  id: string;
  proveedor: string;
  clase: ClaseMedio;
  /** Emisora: su nombre. Soporte: la ubicación. */
  nombre: string;
  /** Emisora: "radio" o "tv". Soporte: Cartel, Luneta de colectivo, etc. */
  tipo: string | null;
  provincia: string | null;
  /** Solo soportes. */
  medida: string | null;
};

export const TIPOS_SOPORTE = ["Cartel", "Luneta de colectivo", "Pantalla LED", "Gigantografía", "Otro"];

const clave = (s: string) => s.trim().toLowerCase();

export const tipoEmisora = (m: Pick<MedioProveedor, "tipo">): "radio" | "tv" => (m.tipo === "tv" ? "tv" : "radio");

/** "Cartel · Tucumán · Av. Mate de Luna 2400 · 8 × 3 m": lo que queda en las observaciones de la línea. */
export const descripcionSoporte = (s: Pick<MedioProveedor, "tipo" | "provincia" | "nombre" | "medida">) =>
  [s.tipo, s.provincia, s.nombre, s.medida].map((x) => x?.trim()).filter(Boolean).join(" · ");

export function buscarEmisora(medios: MedioProveedor[], texto: string) {
  const t = clave(texto);
  return t ? medios.find((m) => m.clase === "emisora" && clave(m.nombre) === t) : undefined;
}

export function buscarSoporte(medios: MedioProveedor[], texto: string) {
  const t = clave(texto);
  return t ? medios.find((m) => m.clase === "soporte" && clave(descripcionSoporte(m)) === t) : undefined;
}
