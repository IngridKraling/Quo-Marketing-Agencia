/**
 * Orden de publicidad (Proyectos especiales → Plan de medios): radios o canales por plaza, con los pases de cada
 * día y el costo por segundo de la radio. Se guarda como una línea del presupuesto (columna `orden`), que lleva al
 * presupuesto el costo real (con la comisión de agencia descontada) y la venta.
 *
 *   costo real por segundo = costo de la radio × (1 − comisión de agencia)
 *   venta por segundo      = costo real × markup (o el precio que se escribió a mano)
 *   segundos               = pases × duración
 */
import { redondear } from "@/lib/presupuesto-calc";

export type MedioOrden = {
  id: string;
  /** Provincia (en la UI dice "Provincia"; el campo conserva el nombre). */
  plaza: string;
  /** Radio o TV. Vacío = radio. */
  tipo?: "radio" | "tv";
  proveedor: string | null;
  /** Radio, canal o programa. */
  radio: string;
  horario: string;
  /** Duración del spot en segundos. */
  duracion: number | null;
  /** Costo por segundo que cobra la radio (neto, antes de la comisión de agencia). */
  costoSeg: number | null;
  /** Markup propio (multiplicador, ej. 1,4). Vacío = el del presupuesto. */
  markup: number | null;
  /** Precio por segundo para el cliente escrito a mano (para que cierre un importe). Vacío = se calcula. */
  ventaSegManual: number | null;
  /** Pases por día: { "2026-09-14": 3 }. */
  pases: Record<string, number>;
};

export type Orden = {
  campana: string;
  desde: string; // AAAA-MM-DD
  hasta: string; // AAAA-MM-DD
  /** Comisión de agencia que da el proveedor, en % (una por orden). */
  comisionPct: number;
  /** Tope del cliente para este plan: venta sin IVA. Vacío = sin tope. */
  tope?: number | null;
  medios: MedioOrden[];
};

/** Medio nuevo en una provincia; copia proveedor, tipo, horario y duración del anterior de la misma provincia. */
export const medioVacio = (plaza: string, base?: MedioOrden): MedioOrden => ({
  id: crypto.randomUUID(),
  plaza,
  tipo: base?.tipo ?? "radio",
  proveedor: base?.proveedor ?? null,
  radio: "",
  horario: base?.horario ?? "",
  duracion: base?.duracion ?? null,
  costoSeg: null,
  markup: null,
  ventaSegManual: null,
  pases: {},
});

/** Orden nueva: arranca con una fila lista para cargar. */
export const ORDEN_VACIA = (desde: string, campana = ""): Orden => ({ campana, desde, hasta: desde, comisionPct: 0, medios: [medioVacio("")] });

export const DIAS_SEMANA = ["D", "L", "M", "M", "J", "V", "S"];
export const NOMBRE_MES = ["Enero", "Febrero", "Marzo", "Abril", "Mayo", "Junio", "Julio", "Agosto", "Septiembre", "Octubre", "Noviembre", "Diciembre"];

const iso = (d: Date) => d.toISOString().slice(0, 10);
const dia = (s: string) => new Date(`${s}T00:00:00Z`);
/** Día de la semana (0 = domingo). */
export const diaSemana = (fecha: string) => dia(fecha).getUTCDay();
export const esFinde = (fecha: string) => diaSemana(fecha) === 0 || diaSemana(fecha) === 6;

/** Meses de la campaña, cada uno con sus días (solo los que están entre desde y hasta). */
export function mesesDeOrden(desde: string, hasta: string): { clave: string; nombre: string; dias: string[] }[] {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(desde) || !/^\d{4}-\d{2}-\d{2}$/.test(hasta) || desde > hasta) return [];
  const meses: { clave: string; nombre: string; dias: string[] }[] = [];
  for (let d = dia(desde); iso(d) <= hasta && meses.length < 24 * 31; d = new Date(d.getTime() + 864e5)) {
    const f = iso(d);
    const clave = f.slice(0, 7);
    let m = meses[meses.length - 1];
    if (!m || m.clave !== clave) {
      m = { clave, nombre: NOMBRE_MES[Number(clave.slice(5, 7)) - 1], dias: [] };
      meses.push(m);
    }
    m.dias.push(f);
  }
  return meses;
}

/** Números de un medio en un conjunto de días (por ejemplo, un mes) o en toda la campaña. */
export function calcularMedio(m: MedioOrden, comisionPct: number, markupDefault: number, dias?: string[]) {
  const enRango = dias ? dias : Object.keys(m.pases);
  const pases = enRango.reduce((s, d) => s + (m.pases[d] ?? 0), 0);
  const segundos = pases * (m.duracion ?? 0);
  const costoSeg = m.costoSeg ?? 0;
  const costoSegReal = redondear(costoSeg * (1 - (comisionPct || 0) / 100));
  const markup = m.markup ?? markupDefault;
  const ventaSeg = m.ventaSegManual ?? redondear(costoSegReal * markup);
  return {
    pases,
    segundos,
    costoSeg,
    costoSegReal,
    /** Markup que queda (si el precio se escribió a mano, el que resulta de ese precio). */
    markup: m.ventaSegManual != null && costoSegReal ? redondear(m.ventaSegManual / costoSegReal) : markup,
    ventaSeg,
    manual: m.ventaSegManual != null,
    /** Lo que factura la radio: segundos × su costo por segundo. */
    costoBruto: redondear(segundos * costoSeg),
    /** Nuestro costo: con la comisión de agencia descontada. */
    // Como el Excel: costo del medio menos la comisión sobre el total (sin redondear el costo por segundo).
    costoReal: redondear(segundos * costoSeg * (1 - (comisionPct || 0) / 100)),
    venta: redondear(segundos * ventaSeg),
  };
}

/** Totales de la orden (o de los medios de un proveedor). */
export function totalesOrden(o: Orden, markupDefault: number, medios = o.medios) {
  const filas = medios.map((m) => calcularMedio(m, o.comisionPct, markupDefault, diasDeLaOrden(o)));
  const suma = (k: "pases" | "segundos" | "costoBruto" | "costoReal" | "venta") => redondear(filas.reduce((s, f) => s + f[k], 0));
  const costoBruto = suma("costoBruto");
  const comision = redondear((costoBruto * (o.comisionPct || 0)) / 100);
  return {
    pases: suma("pases"),
    segundos: suma("segundos"),
    costoBruto,
    comision,
    costoReal: suma("costoReal"),
    venta: suma("venta"),
  };
}

/** Días de la campaña (los pases cargados fuera del rango no cuentan). */
export const diasDeLaOrden = (o: Orden) => mesesDeOrden(o.desde, o.hasta).flatMap((m) => m.dias);

/** Campos de la línea del presupuesto que salen de la orden (costo real y la venta exacta como markup). */
export function lineaDeOrden(o: Orden, markupDefault: number) {
  const t = totalesOrden(o, markupDefault);
  const proveedores = [...new Set(o.medios.map((m) => m.proveedor?.trim()).filter(Boolean))];
  return {
    concepto: `Orden de publicidad${o.campana.trim() ? ` · ${o.campana.trim()}` : ""}`,
    unidad: "Orden",
    origen: "proveedor" as const,
    proveedor: proveedores.length === 1 ? proveedores[0]! : proveedores.length ? "Varios" : null,
    cantidad: 1,
    precio_unitario: null,
    horas: null,
    dias: null,
    cotizacion_total: t.costoReal,
    // La venta es la suma de cada radio (cada una con su markup o su precio a mano): se guarda como markup de la línea.
    markup: t.costoReal ? t.venta / t.costoReal : null,
  };
}

/** Pone los mismos pases en todos los días de un mes según el día de la semana (L a V, sábado, domingo). */
export function aplicarPatron(m: MedioOrden, dias: string[], lv: number | null, sab: number | null, dom: number | null): MedioOrden {
  const pases = { ...m.pases };
  for (const d of dias) {
    const w = diaSemana(d);
    const v = w === 6 ? sab : w === 0 ? dom : lv;
    if (v) pases[d] = v;
    else delete pases[d];
  }
  return { ...m, pases };
}

/** Copia los pases de un mes al siguiente, día de la semana por día de la semana (el último de cada uno). */
export function copiarMes(m: MedioOrden, origen: string[], destino: string[]): MedioOrden {
  const porDia = new Map<number, number>();
  for (const d of origen) porDia.set(diaSemana(d), m.pases[d] ?? 0);
  const pases = { ...m.pases };
  for (const d of destino) {
    const v = porDia.get(diaSemana(d)) ?? 0;
    if (v) pases[d] = v;
    else delete pases[d];
  }
  return { ...m, pases };
}

/** Nombre del proveedor de un medio para agrupar ("" = sin proveedor). */
export const nombreProveedor = (m: MedioOrden) => m.proveedor?.trim() ?? "";

/**
 * Provincia → proveedor → emisoras, en el orden en que aparecen por primera vez.
 * (Las emisoras de un proveedor quedan juntas aunque en la lista estén salteadas.)
 */
export function gruposDeOrden(medios: MedioOrden[]) {
  const plazas: { plaza: string; proveedores: { proveedor: string; medios: MedioOrden[] }[] }[] = [];
  for (const m of medios) {
    const plaza = m.plaza.trim();
    let g = plazas.find((x) => x.plaza === plaza);
    if (!g) plazas.push((g = { plaza, proveedores: [] }));
    const proveedor = nombreProveedor(m);
    let pv = g.proveedores.find((x) => x.proveedor === proveedor);
    if (!pv) g.proveedores.push((pv = { proveedor, medios: [] }));
    pv.medios.push(m);
  }
  return plazas;
}

/** Pases y venta de cada emisora en cada mes de la campaña (y el total de cada mes). */
export function resumenPorMes(o: Orden, markupDefault: number) {
  const meses = mesesDeOrden(o.desde, o.hasta);
  const filas = o.medios.map((m) => ({
    medio: m,
    meses: meses.map((mes) => {
      const r = calcularMedio(m, o.comisionPct, markupDefault, mes.dias);
      return { pases: r.pases, venta: r.venta };
    }),
  }));
  const totalMes = meses.map((_, i) => ({
    pases: filas.reduce((s, f) => s + f.meses[i].pases, 0),
    venta: redondear(filas.reduce((s, f) => s + f.meses[i].venta, 0)),
  }));
  return { meses, filas, totalMes };
}

/** Cuánto queda del tope del cliente (negativo = se pasó). Sin tope, null. */
export const restoDelTope = (o: Orden, venta: number) => (o.tope ? redondear(o.tope - venta) : null);
