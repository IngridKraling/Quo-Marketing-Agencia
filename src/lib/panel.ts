/**
 * Números del Panel: ventas del mes (por facturación, aprobación o ejecución), pendientes, seguimiento de
 * enviados y márgenes. Funciones puras: la página trae los datos y el navegador filtra y calcula.
 */
import { DIAS_SIN_RESPUESTA, PRIMER_DIA, diasEntre } from "@/lib/formato";
import { estaCongelado, redondear, type Estado } from "@/lib/presupuesto-calc";

export type PanelPpto = {
  id: string;
  codigo: string | null;
  titulo: string;
  cliente: string | null;
  marca: string | null;
  areaId: string | null;
  estado: Estado;
  venta: number;
  contribucion: number;
  impuestos: number;
  /**
   * Costo real: lo de las facturas de compra y, en las líneas que todavía no tienen factura, lo presupuestado
   * (null = se usa el costo presupuestado).
   */
  costoReal: number | null;
  /** Parte del costo real que todavía no tiene factura de compra (cuenta con lo presupuestado). */
  costoSinFactura?: number;
  fechaElaboracion: string | null;
  /** AAAA-MM-DD (hora de Argentina). */
  aprobadoAt: string | null;
  fechaEvento: string | null;
  fechaCertificacion: string | null;
  fechaEnvio: string | null;
  /** Panel nivel 2: venta y contribución por rubro, y costo por proveedor. */
  rubros?: { nombre: string; venta: number; contribucion: number }[];
  proveedores?: { nombre: string; costo: number }[];
};

/** Gasto general de Agencia: factura de compra con cuenta de Agencia que no es de ningún presupuesto. */
export type PanelGasto = { mes: string; cuenta: string; neto: number };

/** Gastos generales de Agencia de un mes. */
export const gastosDelMes = (gastos: PanelGasto[], mes: string) => redondear(gastos.filter((g) => g.mes === mes).reduce((s, g) => s + g.neto, 0));

/** Gastos generales por cuenta en cada uno de los `meses` (las cuentas con más gasto primero). */
export function gastosPorCuenta(gastos: PanelGasto[], meses: string[]) {
  const filas = new Map<string, number[]>();
  for (const g of gastos) {
    const i = meses.indexOf(g.mes);
    if (i < 0) continue;
    const f = filas.get(g.cuenta) ?? meses.map(() => 0);
    f[i] = redondear(f[i] + g.neto);
    filas.set(g.cuenta, f);
  }
  return [...filas.entries()]
    .map(([cuenta, valores]) => ({ cuenta, valores, total: redondear(valores.reduce((s, v) => s + v, 0)) }))
    .sort((a, b) => b.total - a.total || a.cuenta.localeCompare(b.cuenta));
}

export type PanelFactura = {
  presupuestoId: string;
  importe: number;
  /** AAAA-MM o "". */
  periodo: string;
  facturada: boolean;
  pagada: boolean;
  /** AAAA-MM-DD: cuándo se cargó el FC N° y cuándo se cobró. */
  fechaFc?: string | null;
  fechaCobro?: string | null;
};

/** Cómo se cuentan las ventas del mes. */
export type Base = "fac" | "apr" | "eje";
export const BASES: Record<Base, { boton: string; titulo: string; explicacion: string }> = {
  fac: { boton: "Facturación", titulo: "Facturado", explicacion: "Importe de las facturas con FC N°, según su período (pestaña Facturación)." },
  apr: { boton: "Aprobación", titulo: "Aprobado", explicacion: "Venta de los presupuestos según la fecha en que se aprobaron." },
  eje: {
    boton: "Ejecución",
    titulo: "Ejecutado",
    explicacion: "Venta de los presupuestos aprobados según la fecha del evento o, en Trade, la fecha de certificación.",
  },
};

const MESES = ["Ene", "Feb", "Mar", "Abr", "May", "Jun", "Jul", "Ago", "Sep", "Oct", "Nov", "Dic"];
/** "2026-11" → "Nov 26". */
export const nombreMes = (aaaamm: string) => `${MESES[Number(aaaamm.slice(5, 7)) - 1]} ${aaaamm.slice(2, 4)}`;
/** Suma meses a un AAAA-MM. */
export function sumarMeses(aaaamm: string, n: number) {
  const total = Number(aaaamm.slice(0, 4)) * 12 + Number(aaaamm.slice(5, 7)) - 1 + n;
  return `${Math.floor(total / 12)}-${String((total % 12) + 1).padStart(2, "0")}`;
}
/** Primer mes con datos en la app: los selectores de mes y el gráfico arrancan acá. */
export const PRIMER_MES = PRIMER_DIA.slice(0, 7);

/** Los últimos `n` meses terminando en `hasta` (el más viejo primero). */
export const ultimosMeses = (hasta: string, n: number) => Array.from({ length: n }, (_, i) => sumarMeses(hasta, i - n + 1));

/** Fecha con la que cuenta un presupuesto aprobado en "Ejecución": la del evento o, en Trade, la de certificación. */
export const fechaEjecucion = (p: PanelPpto) => p.fechaEvento ?? p.fechaCertificacion;

type Movimiento = { p: PanelPpto; mes: string; monto: number };

/** Lo que suma a las ventas de cada mes según la base elegida. */
export function movimientos(pptos: PanelPpto[], facturas: PanelFactura[], base: Base): Movimiento[] {
  if (base === "fac") {
    const porId = new Map(pptos.map((p) => [p.id, p]));
    return facturas
      .filter((f) => f.facturada && f.periodo && porId.has(f.presupuestoId))
      .map((f) => ({ p: porId.get(f.presupuestoId)!, mes: f.periodo, monto: f.importe }));
  }
  return pptos
    .filter((p) => estaCongelado(p.estado))
    .map((p) => ({ p, fecha: base === "apr" ? p.aprobadoAt : fechaEjecucion(p) }))
    .filter((x): x is { p: PanelPpto; fecha: string } => !!x.fecha)
    .map(({ p, fecha }) => ({ p, mes: fecha.slice(0, 7), monto: p.venta }));
}

/** Ventas de cada uno de los `meses` (AAAA-MM) según la base elegida; sirve para comparar con el año anterior. */
export function ventasPorMes(pptos: PanelPpto[], facturas: PanelFactura[], base: Base, meses: string[]) {
  const movs = movimientos(pptos, facturas, base);
  return meses.map((m) => redondear(movs.filter((x) => x.mes === m).reduce((s, x) => s + x.monto, 0)));
}

/** Variación porcentual entre dos montos (null si no hay contra qué comparar). */
export const variacion = (actual: number, anterior: number) => (anterior ? redondear(((actual - anterior) / anterior) * 100) : null);

/** Aprobados que no entran en "Ejecución" porque no tienen fecha de evento ni de certificación. */
export const sinFechaEjecucion = (pptos: PanelPpto[]) => pptos.filter((p) => estaCongelado(p.estado) && !fechaEjecucion(p));

const pct = (parte: number, total: number) => (total ? redondear((parte / total) * 100) : null);

/**
 * Lo real de un monto vendido: su parte del costo real, de los impuestos y de lo que falta facturar del presupuesto.
 * Sin costo real, cuenta el presupuestado.
 */
function realDe(m: Movimiento) {
  const { p } = m;
  const parte = p.venta ? m.monto / p.venta : 0;
  const costoPpto = p.venta - p.contribucion - p.impuestos;
  const costo = parte * (p.costoReal ?? costoPpto);
  return {
    costo,
    contribucion: m.monto - costo - parte * p.impuestos,
    contribucionPpto: parte * p.contribucion,
    sinFactura: parte * (p.costoReal == null ? costoPpto : (p.costoSinFactura ?? 0)),
  };
}

export type Panel = ReturnType<typeof calcularPanel>;

/**
 * Todos los números del panel para un conjunto de presupuestos (ya filtrados por área y cliente) y sus facturas.
 * `mes` es el AAAA-MM elegido; `hoy` (AAAA-MM-DD) se usa para los días sin respuesta.
 */
export function calcularPanel(pptos: PanelPpto[], facturasTodas: PanelFactura[], base: Base, mes: string, hoy: string) {
  const ids = new Set(pptos.map((p) => p.id));
  const facturas = facturasTodas.filter((f) => ids.has(f.presupuestoId));
  const movs = movimientos(pptos, facturas, base);
  const delMes = movs.filter((m) => m.mes === mes);
  const venta = redondear(delMes.reduce((s, m) => s + m.monto, 0));
  const ventaAnterior = redondear(movs.filter((m) => m.mes === sumarMeses(mes, -1)).reduce((s, m) => s + m.monto, 0));

  // Margen de contribución de lo vendido en el mes (cada monto con el margen de su presupuesto).
  const contribucion = delMes.reduce((s, m) => s + (m.p.venta ? (m.monto * m.p.contribucion) / m.p.venta : 0), 0);
  // Lo real: cada monto con el costo real de su presupuesto (si se facturó en partes, la parte que corresponde).
  const reales = new Map<string, { p: PanelPpto; venta: number; costo: number; contribucion: number; contribucionPpto: number; sinFactura: number }>();
  for (const m of delMes) {
    const r = realDe(m);
    const x = reales.get(m.p.id) ?? { p: m.p, venta: 0, costo: 0, contribucion: 0, contribucionPpto: 0, sinFactura: 0 };
    x.venta += m.monto;
    x.costo += r.costo;
    x.contribucion += r.contribucion;
    x.contribucionPpto += r.contribucionPpto;
    x.sinFactura += r.sinFactura;
    reales.set(m.p.id, x);
  }
  const porPpto = [...reales.values()].map((x) => ({
    ...x,
    venta: redondear(x.venta),
    costo: redondear(x.costo),
    contribucion: redondear(x.contribucion),
    sinFactura: redondear(x.sinFactura),
    margenPct: pct(x.contribucion, x.venta),
    margenPptoPct: pct(x.contribucionPpto, x.venta),
  }));
  const costoReal = redondear(porPpto.reduce((s, x) => s + x.costo, 0));
  const contribReal = redondear(porPpto.reduce((s, x) => s + x.contribucion, 0));

  // Pendientes: foto de hoy (no dependen del mes elegido).
  // Solo lo aprobado (no los cancelados, rechazados ni los desaprobados para editarlos).
  const aprobadosIds = new Set(pptos.filter((p) => estaCongelado(p.estado)).map((p) => p.id));
  const aFacturar = facturas.filter((f) => !f.facturada && aprobadosIds.has(f.presupuestoId));
  const aCobrar = facturas.filter((f) => f.facturada && !f.pagada);
  const suma = (fs: PanelFactura[]) => redondear(fs.reduce((s, f) => s + f.importe, 0));

  // Enviados: los que esperan respuesta, del que lleva más días al que menos.
  const enviados = pptos
    .filter((p) => p.estado === "enviado")
    .map((p) => ({ p, dias: p.fechaEnvio ? diasEntre(p.fechaEnvio, hoy) : null }))
    .sort((a, b) => (b.dias ?? -1) - (a.dias ?? -1));
  const sinRespuesta = enviados.filter((e) => e.dias != null && e.dias >= DIAS_SIN_RESPUESTA);

  // Tasa de aprobación: de los elaborados en los 3 meses que terminan en el mes elegido (sin borradores ni enviados
  // que todavía esperan respuesta), cuántos se aprobaron.
  const desde = sumarMeses(mes, -2);
  const decididos = pptos.filter((p) => {
    const m = p.fechaElaboracion?.slice(0, 7);
    return !!m && m >= desde && m <= mes && p.estado !== "borrador" && p.estado !== "enviado";
  });
  const aprobados = decididos.filter((p) => estaCongelado(p.estado)).length;

  // Por cliente: lo vendido en el mes y lo pendiente.
  const clientes = new Map<string, { cliente: string; venta: number; contribucion: number; aFacturar: number; aCobrar: number }>();
  const fila = (c: string | null) => {
    const k = c ?? "Sin cliente";
    if (!clientes.has(k)) clientes.set(k, { cliente: k, venta: 0, contribucion: 0, aFacturar: 0, aCobrar: 0 });
    return clientes.get(k)!;
  };
  const porId = new Map(pptos.map((p) => [p.id, p]));
  for (const m of delMes) {
    const c = fila(m.p.cliente);
    c.venta += m.monto;
    c.contribucion += realDe(m).contribucion;
  }
  for (const f of aFacturar) fila(porId.get(f.presupuestoId)?.cliente ?? null).aFacturar += f.importe;
  for (const f of aCobrar) fila(porId.get(f.presupuestoId)?.cliente ?? null).aCobrar += f.importe;

  return {
    venta,
    ventaAnterior,
    variacionPct: ventaAnterior ? redondear(((venta - ventaAnterior) / ventaAnterior) * 100) : null,
    cantidad: new Set(delMes.map((m) => m.p.id)).size,
    margenPct: pct(contribucion, venta),
    margenRealPct: pct(contribReal, venta),
    costoReal,
    contribucionReal: contribReal,
    sinFactura: redondear(porPpto.reduce((s, x) => s + x.sinFactura, 0)),
    /** Rentabilidad de cada presupuesto del mes: los que peor salieron primero. */
    porPresupuesto: porPpto.sort((a, b) => (a.margenPct ?? 0) - (b.margenPct ?? 0)),
    aFacturar: suma(aFacturar),
    cantAFacturar: new Set(aFacturar.map((f) => f.presupuestoId)).size,
    aCobrar: suma(aCobrar),
    cantACobrar: aCobrar.length,
    enviados,
    sinRespuesta: sinRespuesta.length,
    sinRespuestaVenta: redondear(sinRespuesta.reduce((s, e) => s + e.p.venta, 0)),
    tasa: { aprobados, total: decididos.length, pct: pct(aprobados, decididos.length) },
    serie: ultimosMeses(mes, 12)
      .filter((m) => m >= PRIMER_MES)
      .map((m) => {
        const delM = movs.filter((x) => x.mes === m);
        return { mes: m, monto: redondear(delM.reduce((s, x) => s + x.monto, 0)), contribucion: redondear(delM.reduce((s, x) => s + realDe(x).contribucion, 0)) };
      }),
    porCliente: [...clientes.values()]
      .filter((c) => c.venta || c.aFacturar || c.aCobrar)
      .sort((a, b) => b.venta - a.venta || b.aFacturar - a.aFacturar),
    sinFecha: base === "eje" ? sinFechaEjecucion(pptos).length : 0,
  };
}
