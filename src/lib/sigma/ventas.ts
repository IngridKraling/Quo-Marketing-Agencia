/**
 * Cruce de las facturas de venta de Sigma con Facturación (funciones puras).
 *   · FC sin cargar: para cada fila sin FC N°, las facturas de Sigma del mismo cliente con el mismo neto (± tolerancia)
 *     que todavía no están anotadas en otra fila → se sugieren («Usar esta»).
 *   · Cobranza: si la FC anotada en una fila figura «pagada» en Sigma → se marca cobrada (con la fecha del recibo).
 */

/** Lo que usamos de ExportFacturas. */
export type FacturaVentaSigma = {
  id: number;
  fecha: string;
  comprobanteCodigo: string;
  comprobanteNumero: string;
  comprobanteTipo: string;
  letra: string;
  empresa: string;
  puntoVenta: number;
  clienteId: string;
  subtotal: number;
  totalComprobante: number;
  estado: string; // impaga / pagada / anulada
  /** Observación de la factura: ahí se escribe la OC del cliente (ej. «OC 4500123456»). */
  observacion?: string | null;
  /** Solo con items=S: los artículos facturados (Sigma no devuelve el texto libre de cada renglón). */
  items?: { articuloId: string; cantidad?: number; precioUnitario?: number }[] | null;
};

/** Facturas de la agencia: empresa 0001, comprobantes FA5 / FAC5 (los demás códigos son del otro negocio). */
export const esDeLaAgencia = (f: Pick<FacturaVentaSigma, "empresa" | "comprobanteCodigo" | "comprobanteTipo">) =>
  f.empresa === "0001" && f.comprobanteTipo === "F" && /^FAC?5$/.test(f.comprobanteCodigo.trim());

/** «FA A 0001-00001384», como se escribe en Facturación. */
export function textoFc(f: Pick<FacturaVentaSigma, "comprobanteCodigo" | "letra" | "puntoVenta" | "comprobanteNumero">): string {
  const tipo = f.comprobanteCodigo.trim().replace(/\d+$/, "");
  return `${tipo} ${f.letra.trim()} ${String(f.puntoVenta).padStart(4, "0")}-${f.comprobanteNumero.trim().padStart(8, "0")}`;
}

/** Número de la FC escrita a mano (el último grupo de números): «FA A 0001-00001384» → 1384. */
export function numeroDeFc(texto: string | null | undefined): number | null {
  const m = (texto ?? "").match(/(\d+)\D*$/);
  return m ? Number(m[1]) : null;
}

/** Diferencia aceptada entre el neto de la fila y el de Sigma: redondeos al facturar (0,1 %, mínimo $1). */
export const toleranciaNeto = (importe: number) => Math.max(1, Math.abs(importe) * 0.001);

const seis = (c: string) => c.trim().padStart(6, "0");
/** a puede ser una lista: un cliente de la agencia (ej. ROMAR) agrupa varias razones sociales de Sigma (Gemsa, Rolcar…). */
const mismoCliente = (a: string | string[] | null | undefined, b: string | null | undefined) =>
  !!a && !!b && (Array.isArray(a) ? a : [a]).some((x) => !!x && seis(x) === seis(b));

export type FilaCruce = { id: string; clienteSigma: string | string[] | null; importe: number; fc: string | null; pagada: boolean; oc?: string | null };
export type Sugerencia = { sigmaId: number; fc: string; fecha: string; subtotal: number; porOc?: boolean };

/** Solo los dígitos de una OC («OC 4500-123456» → «4500123456»); las de menos de 4 dígitos no se usan para cruzar. */
const digitosOc = (oc: string | null | undefined) => {
  const d = (oc ?? "").replace(/\D/g, "");
  return d.length >= 4 ? d : null;
};
/** ¿La observación de la factura de Sigma menciona esa OC? (como número suelto, no dentro de otro más largo) */
export function mencionaOc(observacion: string | null | undefined, oc: string | null | undefined): boolean {
  const d = digitosOc(oc);
  if (!d || !observacion) return false;
  return (observacion.match(/\d[\d.\-/ ]*\d|\d/g) ?? []).some((n) => n.replace(/\D/g, "") === d);
}
/** Factura de Sigma que todavía no está anotada en ninguna fila (para «Buscar en Sigma»). */
export type LibreSigma = Sugerencia & { clienteId: string; pagada: boolean; detalle: string };

/** Lo que dice la factura: los artículos (ej. «ACTIVACIONES · FEE MENSUAL AGENCIA») y la observación. */
export function detalleFactura(f: Pick<FacturaVentaSigma, "items" | "observacion">, articulos: Map<string, string>): string {
  const nombres = [...new Set((f.items ?? []).map((i) => articulos.get(i.articuloId.trim()) ?? i.articuloId.trim()).filter(Boolean))];
  return [nombres.join(" · "), (f.observacion ?? "").trim()].filter(Boolean).join(" — ");
}

const sinEspacios = (t: string) => t.replace(/\s+/g, "").toUpperCase();
/** ¿Esa FC de Sigma ya está anotada en alguna fila? (mismo cliente y número, o el mismo texto de FC). */
const yaUsada = (filas: FilaCruce[], f: FacturaVentaSigma) =>
  filas.some(
    (x) =>
      !!x.fc?.trim() &&
      ((mismoCliente(x.clienteSigma, f.clienteId) && numeroDeFc(x.fc) === Number(f.comprobanteNumero)) || sinEspacios(x.fc) === sinEspacios(textoFc(f))),
  );

/** Las FC de la agencia en Sigma que no están en ninguna fila: las más nuevas primero. */
export function libresSigma(filas: FilaCruce[], facturas: FacturaVentaSigma[], articulos: Map<string, string> = new Map()): LibreSigma[] {
  return facturas
    .filter((f) => esDeLaAgencia(f) && f.estado !== "anulada" && !yaUsada(filas, f))
    .sort((a, b) => b.fecha.localeCompare(a.fecha) || Number(b.comprobanteNumero) - Number(a.comprobanteNumero))
    .map((f) => ({ sigmaId: f.id, fc: textoFc(f), fecha: f.fecha, subtotal: Number(f.subtotal), clienteId: f.clienteId.trim().padStart(6, "0"), pagada: f.estado === "pagada", detalle: detalleFactura(f, articulos) }));
}

/** Facturas de Sigma que pueden ser la FC de cada fila sin FC. */
export function sugerirFc(filas: FilaCruce[], facturas: FacturaVentaSigma[]): Record<string, Sugerencia[]> {
  const agencia = facturas.filter((f) => esDeLaAgencia(f) && f.estado !== "anulada");
  // Las que ya están anotadas en alguna fila no se vuelven a sugerir.
  const libres = agencia.filter((f) => !yaUsada(filas, f));
  const res: Record<string, Sugerencia[]> = {};
  for (const x of filas) {
    if (x.fc?.trim()) continue;
    const c = libres
      .filter((f) => mencionaOc(f.observacion, x.oc) || (!!x.clienteSigma && x.importe > 0 && mismoCliente(x.clienteSigma, f.clienteId) && Math.abs(Number(f.subtotal) - x.importe) <= toleranciaNeto(x.importe)))
      // Primero las que dicen la OC; después la de monto más parecido; a igual monto, la más nueva.
      .sort(
        (a, b) =>
          Number(mencionaOc(b.observacion, x.oc)) - Number(mencionaOc(a.observacion, x.oc)) ||
          Math.abs(Number(a.subtotal) - x.importe) - Math.abs(Number(b.subtotal) - x.importe) ||
          b.fecha.localeCompare(a.fecha),
      )
      .map((f) => ({ sigmaId: f.id, fc: textoFc(f), fecha: f.fecha, subtotal: Number(f.subtotal), ...(mencionaOc(f.observacion, x.oc) ? { porOc: true } : {}) }));
    if (c.length) res[x.id] = c;
  }
  return res;
}

/**
 * Asociación automática por OC: si la OC de una fila sin FC aparece en la observación de UNA sola FC libre de Sigma,
 * y ninguna otra fila sin FC tiene esa OC (una OC dividida en partes no se asocia sola), esa FC es de la fila.
 */
export function asociarPorOc(filas: FilaCruce[], facturas: FacturaVentaSigma[]): { id: string; fc: string; fecha: string }[] {
  const libres = facturas.filter((f) => esDeLaAgencia(f) && f.estado !== "anulada" && !yaUsada(filas, f));
  const sinFc = filas.filter((x) => !x.fc?.trim() && digitosOc(x.oc));
  const res: { id: string; fc: string; fecha: string }[] = [];
  for (const x of sinFc) {
    if (sinFc.filter((y) => digitosOc(y.oc) === digitosOc(x.oc)).length > 1) continue;
    const f = libres.filter((f) => mencionaOc(f.observacion, x.oc));
    if (f.length === 1) res.push({ id: x.id, fc: textoFc(f[0]), fecha: f[0].fecha });
  }
  return res;
}

/** Filas con FC que en Sigma figuran pagadas: id de la fila → fecha de cobro (la del recibo, o null si no se sabe). */
export function cobradasEnSigma(filas: FilaCruce[], facturas: FacturaVentaSigma[], fechaCobro: Map<number, string>): { id: string; fecha: string | null }[] {
  const agencia = facturas.filter(esDeLaAgencia);
  const res: { id: string; fecha: string | null }[] = [];
  for (const x of filas) {
    if (x.pagada || !x.fc?.trim()) continue;
    const n = numeroDeFc(x.fc);
    const f = agencia.filter((f) => mismoCliente(x.clienteSigma, f.clienteId) && Number(f.comprobanteNumero) === n);
    if (f.length === 1 && f[0].estado === "pagada") res.push({ id: x.id, fecha: fechaCobro.get(f[0].id) ?? null });
  }
  return res;
}
