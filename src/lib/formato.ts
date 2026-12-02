const ars = new Intl.NumberFormat("es-AR", { style: "currency", currency: "ARS", maximumFractionDigits: 2 });
const dec = new Intl.NumberFormat("es-AR", { maximumFractionDigits: 2 });
export const pesos = (n: number) => ars.format(n);
export const decimal = (n: number) => dec.format(n);
/** Recibe el porcentaje ya multiplicado por 100 (ej. 23.57). */
export const porcentaje = (n: number) => `${dec.format(n)} %`;
/** Fecha de hoy (AAAA-MM-DD) en hora de Argentina, para que después de las 21 h no dé el día siguiente. */
const diaAR = new Intl.DateTimeFormat("en-CA", { timeZone: "America/Argentina/Buenos_Aires" });
export const hoy = () => diaAR.format(new Date());
export const haceDias = (dias: number) => new Date(Date.now() - dias * 864e5).toISOString().slice(0, 10);
export const fecha = (iso: string | null | undefined) => (iso ? iso.slice(0, 10).split("-").reverse().join("/") : "—");

/**
 * Lee un monto escrito a mano: "$ 30.000,50", "30000", "30.000" o "1,5".
 * Con coma, los puntos son de miles. Sin coma, un punto es de miles solo si separa grupos de 3 cifras ("30.000");
 * si no, es decimal ("30000.5"). Devuelve null si queda vacío o no es un número.
 */
export function parsearMonto(texto: string): number | null {
  let t = texto.replace(/[$\s]/g, "");
  if (!t) return null;
  if (t.includes(",")) t = t.replace(/\./g, "").replace(",", ".");
  else if (/^\d{1,3}(\.\d{3})+$/.test(t)) t = t.replace(/\./g, "");
  const n = Number(t);
  return Number.isFinite(n) && n >= 0 ? n : null;
}

/**
 * Formato mientras se escribe un monto: "$ " + miles con punto + coma y hasta 2 decimales.
 * "200000" → "$ 200.000", "1234,5" → "$ 1.234,5". Un punto escrito al final (teclado numérico) cuenta como coma.
 */
export function formatearMientrasEscribe(texto: string): string {
  let t = texto.replace(/[$\s]/g, "");
  if (!t.includes(",") && t.endsWith(".")) t = `${t.slice(0, -1)},`;
  const coma = t.indexOf(",");
  const entera = (coma >= 0 ? t.slice(0, coma) : t).replace(/\D/g, "").replace(/^0+(?=\d)/, "");
  const decimales = coma >= 0 ? t.slice(coma + 1).replace(/\D/g, "").slice(0, 2) : "";
  if (!entera && coma < 0) return "";
  const miles = (entera || "0").replace(/\B(?=(\d{3})+(?!\d))/g, ".");
  return `$ ${miles}${coma >= 0 ? `,${decimales}` : ""}`;
}

/**
 * Dónde queda el cursor después de formatear: después de la misma cantidad de dígitos (y coma) que tenía antes.
 */
export function cursorDespuesDeFormatear(anterior: string, cursor: number, formateado: string): number {
  const cuenta = anterior.slice(0, cursor).replace(/[^\d,]/g, "").length + (/\.$/.test(anterior.slice(0, cursor)) && !anterior.includes(",") ? 1 : 0);
  if (!cuenta) return formateado.startsWith("$ ") ? 2 : 0;
  let vistos = 0;
  for (let i = 0; i < formateado.length; i++) {
    if (/[\d,]/.test(formateado[i]) && ++vistos === cuenta) return i + 1;
  }
  return formateado.length;
}

/** Primer día con datos en la app: los selectores de fecha y de mes arrancan acá (enero 2026). */
export const PRIMER_DIA = "2026-01-01";

/** Días entre dos fechas AAAA-MM-DD (hasta - desde). */
export const diasEntre = (desde: string, hasta: string) =>
  Math.round((Date.parse(hasta.slice(0, 10)) - Date.parse(desde.slice(0, 10))) / 864e5);
/** "hoy", "hace 1 día", "hace 9 días". */
export const textoDias = (dias: number) => (dias <= 0 ? "Enviado hoy" : `Enviado hace ${dias} ${dias === 1 ? "día" : "días"}`);
/** A partir de estos días un presupuesto enviado se marca en rojo como "sin respuesta". */
export const DIAS_SIN_RESPUESTA = 7;
