/**
 * Pestaña Pendientes: qué hay que hacer, agrupado. Funciones puras (la página trae los datos).
 *   · Para facturar: aprobados sin FC, según de quién depende el próximo paso (pedir la OC / esperar al cliente /
 *     facturar).
 *   · Sin respuesta: enviados hace 7 días o más, y los que tienen el evento en los próximos 7 días sin aprobar.
 *   · No ejecutados: aprobados cuyo evento o certificación ya pasó y no están en Finalizado.
 *   · FC sin enviar: facturas con FC N° que todavía no se le mandaron al cliente.
 *   · Cobranzas: facturas sin cobrar, de la más vieja a la más nueva.
 *   · Documentos sin terminar: documentos para el cliente editados que todavía no se descargaron.
 *   · Costos sin cerrar: aprobados cuyo evento pasó hace más de 30 días y todavía no se cerraron los costos.
 */
import { DIAS_SIN_RESPUESTA, diasEntre } from "@/lib/formato";
import { estaCongelado, type Estado } from "@/lib/presupuesto-calc";

export type PendPpto = {
  id: string;
  codigo: string | null;
  titulo: string;
  cliente: string | null;
  marca: string | null;
  estado: Estado;
  venta: number;
  aprobadoAt: string | null; // AAAA-MM-DD
  fechaEnvio: string | null;
  fechaEvento: string | null;
  /** Fin de la campaña (orden de publicidad): recién después de esa fecha cuenta como no ejecutado. */
  fechaFin?: string | null;
  fechaCertificacion: string | null;
  /** Documento para el cliente editado y todavía sin descargar: cuándo se tocó por última vez (AAAA-MM-DD). */
  documentoSinTerminar?: string | null;
  /** Ya se apretó «Cerrar costos». */
  costosCerrados?: boolean;
};

export type PendFactura = {
  id: string;
  presupuestoId: string;
  orden: number;
  partes: number;
  importe: number;
  oc: string | null;
  fc: string | null;
  ocPedidos: string[]; // AAAA-MM-DD
  pagada: boolean;
  /** Comentarios cargados en Facturación. */
  comentarios?: string | null;
  /** Si la FC ya se le mandó al cliente. */
  fcEnviada?: boolean;
  periodo: string | null; // AAAA-MM
  fechaFc: string | null;
};

/** Días para los avisos. */
export const DIAS_VOLVER_A_PEDIR_OC = 7; // desde el último pedido: conviene volver a pedirla
export const DIAS_OC_DEMORADA = 15; // desde el primer pedido: el cliente se está demorando
export const DIAS_EVENTO_PROXIMO = 7;
export const DIAS_SIN_FECHA_EJECUCION = 30; // aprobados sin fecha de evento ni certificación
export const DIAS_CERRAR_COSTOS = 30; // desde el evento: ya deberían haber llegado todas las facturas

/** Color de la cobranza según los días: verde hasta 30, ámbar de 30 a 45, rojo desde 45. */
export const colorCobranza = (dias: number) => (dias >= 45 ? "rojo" : dias >= 30 ? "ambar" : "verde");

export type Alerta = "normal" | "ambar" | "rojo";

/** Factura de compra para Pendientes: cuántos ítems le faltan asignar y sus cuotas. */
export type PendCompra = {
  id: string;
  proveedor: string;
  numero: string;
  fecha: string;
  total: number;
  items: number;
  sinAsignar: number;
  cuotas: { id: string; numero: number; vencimiento: string | null; importe: number; pagada: boolean }[];
};

/** Cuotas a proveedores que se muestran: las vencidas y las que vencen en esta cantidad de días. */
export const DIAS_PAGO = 7;

export function calcularPendientes(pptos: PendPpto[], facturas: PendFactura[], hoy: string, compras: PendCompra[] = []) {
  const porId = new Map(pptos.map((p) => [p.id, p]));

  // ---- Para facturar (solo aprobados, filas sin FC) ----
  const sinFc = facturas
    .filter((f) => !f.fc?.trim())
    .map((f) => ({ f, p: porId.get(f.presupuestoId) }))
    .filter((x): x is { f: PendFactura; p: PendPpto } => !!x.p && estaCongelado(x.p.estado));
  const pedirOC = sinFc
    .filter(({ f }) => !f.oc?.trim() && !f.ocPedidos.length)
    .map(({ f, p }) => ({ f, p, diasAprobado: p.aprobadoAt ? diasEntre(p.aprobadoAt, hoy) : null }));
  const esperandoOC = sinFc
    .filter(({ f }) => !f.oc?.trim() && f.ocPedidos.length)
    .map(({ f, p }) => {
      const pedidos = [...f.ocPedidos].sort();
      const desdePrimero = diasEntre(pedidos[0], hoy);
      const desdeUltimo = diasEntre(pedidos[pedidos.length - 1], hoy);
      const alerta: Alerta = desdePrimero > DIAS_OC_DEMORADA ? "rojo" : desdeUltimo >= DIAS_VOLVER_A_PEDIR_OC ? "ambar" : "normal";
      return { f, p, pedidos, desdePrimero, desdeUltimo, alerta };
    })
    .sort((a, b) => b.desdePrimero - a.desdePrimero);
  const facturar = sinFc.filter(({ f }) => !!f.oc?.trim());

  // ---- Sin respuesta ----
  const sinRespuesta = pptos
    .filter((p) => p.estado === "enviado" || p.estado === "borrador")
    .map((p) => {
      const dias = p.estado === "enviado" && p.fechaEnvio ? diasEntre(p.fechaEnvio, hoy) : null;
      const fechaEv = p.fechaEvento ?? p.fechaCertificacion;
      const enDias = fechaEv ? diasEntre(hoy, fechaEv) : null;
      const eventoProximo = enDias != null && enDias >= 0 && enDias <= DIAS_EVENTO_PROXIMO;
      return { p, dias, eventoEnDias: eventoProximo ? enDias : null };
    })
    .filter((x) => (x.dias != null && x.dias >= DIAS_SIN_RESPUESTA) || x.eventoEnDias != null)
    .sort((a, b) => (a.eventoEnDias ?? 99) - (b.eventoEnDias ?? 99) || (b.dias ?? 0) - (a.dias ?? 0));

  // ---- No ejecutados ----
  const noEjecutados = pptos
    .filter((p) => p.estado === "aprobado" || p.estado === "en_ejecucion")
    .map((p) => {
      const fecha = p.fechaFin ?? p.fechaEvento ?? p.fechaCertificacion;
      const diasDesdeFecha = fecha ? diasEntre(fecha, hoy) : null;
      const diasAprobado = p.aprobadoAt ? diasEntre(p.aprobadoAt, hoy) : null;
      return { p, fecha, diasDesdeFecha, diasAprobado };
    })
    .filter((x) => (x.diasDesdeFecha != null ? x.diasDesdeFecha > 0 : (x.diasAprobado ?? 0) > DIAS_SIN_FECHA_EJECUCION))
    .sort((a, b) => (b.diasDesdeFecha ?? b.diasAprobado ?? 0) - (a.diasDesdeFecha ?? a.diasAprobado ?? 0));

  // ---- FC sin enviar: ya tienen FC N° pero todavía no se le mandó al cliente ----
  const sinEnviar = facturas
    .filter((f) => !!f.fc?.trim() && !f.fcEnviada)
    .map((f) => ({ f, p: porId.get(f.presupuestoId) ?? null, dias: f.fechaFc ? Math.max(0, diasEntre(f.fechaFc, hoy)) : null }))
    .sort((a, b) => (b.dias ?? 0) - (a.dias ?? 0));

  // ---- Cobranzas ----
  const cobranzas = facturas
    .filter((f) => !!f.fc?.trim() && !f.pagada)
    .map((f) => {
      const desde = f.fechaFc ?? (f.periodo ? `${f.periodo}-01` : null);
      const dias = desde ? Math.max(0, diasEntre(desde, hoy)) : 0;
      return { f, p: porId.get(f.presupuestoId) ?? null, dias, color: colorCobranza(dias) };
    })
    .sort((a, b) => b.dias - a.dias);

  // ---- Documentos para el cliente sin terminar ----
  const documentos = pptos
    .filter((p) => !!p.documentoSinTerminar)
    .map((p) => ({ p, dias: Math.max(0, diasEntre(p.documentoSinTerminar!, hoy)) }))
    .sort((a, b) => b.dias - a.dias);

  // ---- Costos sin cerrar ----
  const costosSinCerrar = pptos
    .filter((p) => estaCongelado(p.estado) && !p.costosCerrados)
    .map((p) => {
      const fecha = p.fechaFin ?? p.fechaEvento ?? p.fechaCertificacion;
      return { p, fecha, dias: fecha ? diasEntre(fecha, hoy) : null };
    })
    .filter((x): x is { p: PendPpto; fecha: string; dias: number } => x.dias != null && x.dias > DIAS_CERRAR_COSTOS)
    .sort((a, b) => b.dias - a.dias);

  // ---- Compras: ítems sin asignar (olvidos) y cuotas a pagar ----
  const comprasSinAsignar = compras.filter((c) => c.sinAsignar > 0).sort((a, b) => a.fecha.localeCompare(b.fecha));
  const pagos = compras
    .flatMap((c) =>
      c.cuotas
        .filter((q) => !q.pagada && q.vencimiento)
        .map((q) => ({ c, q, dias: diasEntre(hoy, q.vencimiento!) }))
        .filter((x) => x.dias <= DIAS_PAGO),
    )
    .sort((a, b) => a.dias - b.dias);

  const suma = (xs: { f: PendFactura }[]) => xs.reduce((s, x) => s + x.f.importe, 0);
  return {
    pedirOC,
    esperandoOC,
    facturar,
    sinRespuesta,
    noEjecutados,
    sinEnviar,
    cobranzas,
    documentos,
    costosSinCerrar,
    comprasSinAsignar,
    pagos,
    totales: {
      paraFacturar: pedirOC.length + esperandoOC.length + facturar.length,
      paraFacturarImporte: suma([...pedirOC, ...esperandoOC, ...facturar]),
      sinRespuesta: sinRespuesta.length,
      sinRespuestaVenta: sinRespuesta.reduce((s, x) => s + x.p.venta, 0),
      noEjecutados: noEjecutados.length,
      sinEnviar: sinEnviar.length,
      sinEnviarImporte: suma(sinEnviar),
      cobranzas: cobranzas.length,
      cobranzasImporte: suma(cobranzas),
      documentos: documentos.length,
      costosSinCerrar: costosSinCerrar.length,
      comprasSinAsignar: comprasSinAsignar.length,
      pagos: pagos.length,
      pagosImporte: Math.round(pagos.reduce((s, x) => s + x.q.importe, 0) * 100) / 100,
    },
    total: pedirOC.length + esperandoOC.length + facturar.length + sinRespuesta.length + noEjecutados.length + sinEnviar.length + cobranzas.length + documentos.length +
      costosSinCerrar.length + comprasSinAsignar.length + pagos.length,
  };
}

export type Pendientes = ReturnType<typeof calcularPendientes>;
