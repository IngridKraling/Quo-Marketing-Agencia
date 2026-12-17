/**
 * Compras: facturas de compra imputadas ítem por ítem a presupuestos (o a Agencia). Funciones puras.
 */
import { diasEntre } from "@/lib/formato";

export type CuentaSigma = { id: string; cuenta: string; subcuenta: number; nombre: string; area_id: string | null; activo?: boolean };
export type ItemCompra = {
  id?: string;
  cuenta_id: string | null;
  descripcion: string;
  neto: number;
  iva_pct: number;
  presupuesto_id: string | null;
  linea_id: string | null;
};
export type CuotaCompra = { id?: string; numero: number; vencimiento: string | null; importe: number; pagada: boolean; fecha_pago: string | null };

const r2 = (n: number) => Math.round(n * 100) / 100;

/** "CMV BTL · 19 GRAFICA". */
export const textoCuenta = (c: Pick<CuentaSigma, "cuenta" | "subcuenta" | "nombre">) => `${c.cuenta} · ${c.subcuenta} ${c.nombre}`;

/** Neto, IVA y total de una factura (el total suma percepciones y otros impuestos). */
export function totalesCompra(items: Pick<ItemCompra, "neto" | "iva_pct">[], percepciones = 0) {
  const neto = r2(items.reduce((s, i) => s + (Number(i.neto) || 0), 0));
  const iva = r2(items.reduce((s, i) => s + ((Number(i.neto) || 0) * (Number(i.iva_pct) || 0)) / 100, 0));
  return { neto, iva, percepciones: r2(percepciones || 0), total: r2(neto + iva + (percepciones || 0)) };
}

/** Suma meses a una fecha AAAA-MM-DD (si el día no existe, el último del mes: 31/01 + 1 → 28/02). */
export function sumarMeses(iso: string, meses: number): string {
  const [a, m, d] = iso.split("-").map(Number);
  const total = m - 1 + meses;
  const anio = a + Math.floor(total / 12);
  const mes = ((total % 12) + 12) % 12;
  const ultimo = new Date(Date.UTC(anio, mes + 1, 0)).getUTCDate();
  return `${anio}-${String(mes + 1).padStart(2, "0")}-${String(Math.min(d, ultimo)).padStart(2, "0")}`;
}

/** Reparte el total en n cuotas iguales, una por mes desde el primer vencimiento (los centavos que sobran van a la última). */
export function repartirCuotas(total: number, n: number, primerVencimiento: string | null): CuotaCompra[] {
  const cant = Math.max(1, Math.floor(n) || 1);
  const parte = Math.floor((total / cant) * 100) / 100;
  return Array.from({ length: cant }, (_, i) => ({
    numero: i + 1,
    vencimiento: primerVencimiento ? sumarMeses(primerVencimiento, i) : null,
    importe: i === cant - 1 ? r2(total - parte * (cant - 1)) : parte,
    pagada: false,
    fecha_pago: null,
  }));
}

/** Un ítem está sin asignar si no tiene cuenta, o si su cuenta no es de Agencia y no tiene presupuesto. */
export function itemSinAsignar(i: Pick<ItemCompra, "cuenta_id" | "presupuesto_id">, cuentas: Map<string, CuentaSigma>, areaAgencia: string | null): boolean {
  if (!i.cuenta_id) return true;
  const c = cuentas.get(i.cuenta_id);
  if (!c) return true;
  return c.area_id !== areaAgencia && !i.presupuesto_id;
}

export const DIAS_POR_VENCER = 7;

export type EstadoPago = { tipo: "pagada" | "vencida" | "por_vencer" | "pendiente"; dias: number | null; proxima: CuotaCompra | null };

/** Cómo está el pago: todo pagado, una cuota vencida, una por vencer (7 días) o pendiente. */
export function estadoPago(cuotas: CuotaCompra[], hoy: string): EstadoPago {
  const impagas = cuotas.filter((c) => !c.pagada).sort((a, b) => (a.vencimiento ?? "9999").localeCompare(b.vencimiento ?? "9999"));
  if (!impagas.length) return { tipo: "pagada", dias: null, proxima: null };
  const proxima = impagas[0];
  if (!proxima.vencimiento) return { tipo: "pendiente", dias: null, proxima };
  const dias = diasEntre(hoy, proxima.vencimiento);
  return { tipo: dias < 0 ? "vencida" : dias <= DIAS_POR_VENCER ? "por_vencer" : "pendiente", dias, proxima };
}

/* ---------- Estado de resultados de un presupuesto ---------- */

export type LineaEerr = { id: string; rubroId: string | null; concepto: string; costo: number };
export type ItemEerr = { neto: number; linea_id: string | null };

export type FilaEerr = { rubroId: string | null; presupuestado: number; real: number; facturas: number; pendientes: number };

/**
 * Costo presupuestado contra real por rubro. Lo real de cada línea es lo de sus facturas de compra; si todavía no
 * tiene, cuenta lo presupuestado y queda "pendiente". Las facturas sin línea van a "No presupuestado".
 */
export function eerrPorRubro(lineas: LineaEerr[], items: ItemEerr[]) {
  const porLinea = new Map<string, number>();
  let sinLinea = 0;
  const ids = new Set(lineas.map((l) => l.id));
  for (const i of items) {
    if (i.linea_id && ids.has(i.linea_id)) porLinea.set(i.linea_id, (porLinea.get(i.linea_id) ?? 0) + Number(i.neto));
    else sinLinea += Number(i.neto);
  }
  const filas = new Map<string | null, FilaEerr>();
  for (const l of lineas) {
    const f = filas.get(l.rubroId) ?? { rubroId: l.rubroId, presupuestado: 0, real: 0, facturas: 0, pendientes: 0 };
    f.presupuestado += l.costo;
    if (porLinea.has(l.id)) {
      f.real += porLinea.get(l.id)!;
      f.facturas += porLinea.get(l.id)!;
    } else {
      f.real += l.costo;
      if (l.costo > 0) f.pendientes += 1;
    }
    filas.set(l.rubroId, f);
  }
  const rubros = [...filas.values()].map((f) => ({ ...f, presupuestado: r2(f.presupuestado), real: r2(f.real), facturas: r2(f.facturas) }));
  const costoPresupuestado = r2(rubros.reduce((s, f) => s + f.presupuestado, 0));
  const costoReal = r2(rubros.reduce((s, f) => s + f.real, 0) + sinLinea);
  const conFactura = r2(rubros.reduce((s, f) => s + f.facturas, 0) + sinLinea);
  return { rubros, noPresupuestado: r2(sinLinea), costoPresupuestado, costoReal, conFactura, pendientes: rubros.reduce((s, f) => s + f.pendientes, 0) };
}
