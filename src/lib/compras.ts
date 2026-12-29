/**
 * Compras: facturas de compra cargadas como en Sigma (una fila por cuenta) e imputadas a presupuestos (o a Agencia).
 * Funciones puras.
 */
import { diasEntre } from "@/lib/formato";

export type CuentaSigma = {
  id: string;
  codigo: number;
  cuenta: string;
  subcuenta: number | null;
  nombre: string;
  area_id: string | null;
  activo?: boolean;
};
export type ItemCompra = {
  id?: string;
  cuenta_id: string | null;
  descripcion: string;
  neto: number;
  imp: string;
  presupuesto_id: string | null;
  linea_id: string | null;
  /** Va al presupuesto entero (la factura no detalla línea por línea). */
  todo_presupuesto?: boolean;
  /** Personal sin presupuesto: «activaciones» (estándar) o «agencia». */
  destino?: "activaciones" | "agencia" | null;
};
export type CuotaCompra = {
  id?: string;
  numero: number;
  plazo: number | null;
  vencimiento: string | null;
  importe: number;
  pagada: boolean;
  fecha_pago: string | null;
};

const r2 = (n: number) => Math.round(n * 100) / 100;

/* ---------- Como en Sigma ---------- */

/** Empresas de Sigma en las que se cargan compras (siempre en la sucursal 0001). */
export const EMPRESAS = [
  { id: "0001", nombre: "Quo Marketing S.R.L." },
  { id: "0003", nombre: "PRESUPUESTO QUO" },
] as const;
export const SUCURSAL = "0001";
export const CATEGORIA = "01";

/** Códigos de comprobante de compras de Sigma (probados contra ImportCompras). */
export const COMPROBANTES = [
  { id: "FA", nombre: "Factura A" },
  { id: "FB", nombre: "Factura B" },
  { id: "FC", nombre: "Factura C" },
  { id: "CA", nombre: "Nota de crédito A" },
  { id: "CB", nombre: "Nota de crédito B" },
  { id: "CC", nombre: "Nota de crédito C" },
  { id: "DA", nombre: "Nota de débito A" },
  { id: "DB", nombre: "Nota de débito B" },
  { id: "DC", nombre: "Nota de débito C" },
] as const;
export const nombreComprobante = (tipo: string) => COMPROBANTES.find((c) => c.id === tipo)?.nombre ?? tipo;
/** F (factura), C (nota de crédito) o D (nota de débito). */
export const tipoSigma = (tipo: string) => (tipo[0] === "C" ? "C" : tipo[0] === "D" ? "D" : "F");
/** Las notas de crédito restan (costo y total). */
export const signo = (tipo: string) => (tipoSigma(tipo) === "C" ? -1 : 1);
/** Las facturas B y C no discriminan IVA: van como exentas. */
export const impPorDefecto = (tipo: string) => (tipo.endsWith("A") ? "G21" : "EXE");

/** Tipos de impuesto de Sigma (columna "Imp."). Los G* y EXE son costo; los P* son percepciones. */
export const IMPS = [
  { id: "G21", nombre: "G21 · 21%", iva: 21, ivaImp: "I21" },
  { id: "G10", nombre: "G10 · 10,5%", iva: 10.5, ivaImp: "I10" },
  { id: "G27", nombre: "G27 · 27%", iva: 27, ivaImp: "I27" },
  { id: "EXE", nombre: "EXE · sin IVA", iva: 0, ivaImp: null },
  { id: "NGR", nombre: "NGR · no gravado", iva: 0, ivaImp: null },
  { id: "PIB", nombre: "PIB · perc. IIBB", iva: 0, ivaImp: null },
  { id: "PIV", nombre: "PIV · perc. IVA", iva: 0, ivaImp: null },
] as const;
export const esPercepcion = (imp: string) => imp.startsWith("P");
const datosImp = (imp: string) => IMPS.find((x) => x.id === imp);
/** Cuenta de crédito fiscal IVA (compras): la arma la app según el Imp. de cada fila. */
export const CUENTA_IVA = 8008;

/** Imp. que corresponde a una cuenta: percepciones de IIBB (8013) e IVA (8007); el resto, null (lo decide la factura). */
export const impDeCuenta = (codigo: number) => (codigo === 8013 ? "PIB" : codigo === 8007 ? "PIV" : null);

/** "70007-1" o "8007" (sin subcuenta). */
export const codigoCuenta = (c: Pick<CuentaSigma, "codigo" | "subcuenta">) => (c.subcuenta == null ? String(c.codigo) : `${c.codigo}-${c.subcuenta}`);
/** "70007-1 PLAN DE MEDIOS". */
export const textoCuenta = (c: Pick<CuentaSigma, "codigo" | "subcuenta" | "nombre">) => `${codigoCuenta(c)} ${c.nombre}`;

/** Subtotal (lo que es costo), IVA, percepciones y total de una factura, en positivo. */
export function totalesCompra(items: Pick<ItemCompra, "neto" | "imp">[]) {
  let neto = 0;
  let iva = 0;
  let percepciones = 0;
  for (const i of items) {
    const monto = Number(i.neto) || 0;
    if (esPercepcion(i.imp)) percepciones += monto;
    else {
      neto += monto;
      iva += (monto * (datosImp(i.imp)?.iva ?? 0)) / 100;
    }
  }
  return { neto: r2(neto), iva: r2(iva), percepciones: r2(percepciones), total: r2(neto + iva + percepciones) };
}

/** Líneas de IVA (cuenta 8008) que arma la app: una por alícuota. */
export function lineasIva(items: Pick<ItemCompra, "neto" | "imp">[]) {
  const porImp = new Map<string, number>();
  for (const i of items) {
    const d = datosImp(i.imp);
    if (!d?.ivaImp || !d.iva) continue;
    porImp.set(d.ivaImp, (porImp.get(d.ivaImp) ?? 0) + ((Number(i.neto) || 0) * d.iva) / 100);
  }
  return [...porImp].map(([imp, monto]) => ({ imp, monto: r2(monto) })).filter((l) => l.monto);
}

/** Suma días a una fecha AAAA-MM-DD. */
export function sumarDias(iso: string, dias: number): string {
  const d = new Date(`${iso}T00:00:00Z`);
  d.setUTCDate(d.getUTCDate() + dias);
  return d.toISOString().slice(0, 10);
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

/**
 * Reparte el total en n cuotas iguales a 30, 60, 90… días de la fecha de la factura (como Sigma). Los centavos que
 * sobran van a la última.
 */
export function repartirCuotas(total: number, n: number, fecha: string | null): CuotaCompra[] {
  const cant = Math.max(1, Math.floor(n) || 1);
  const parte = Math.floor((total / cant) * 100) / 100;
  return Array.from({ length: cant }, (_, i) => ({
    numero: i + 1,
    plazo: 30 * (i + 1),
    vencimiento: fecha ? sumarDias(fecha, 30 * (i + 1)) : null,
    importe: i === cant - 1 ? r2(total - parte * (cant - 1)) : parte,
    pagada: false,
    fecha_pago: null,
  }));
}

/**
 * Un ítem está sin asignar si no tiene cuenta, o si su cuenta es de un área que no es Agencia y no tiene presupuesto.
 * Las percepciones y las cuentas sin área (impuestos) nunca.
 */
export function itemSinAsignar(
  i: Pick<ItemCompra, "cuenta_id" | "presupuesto_id"> & { imp?: string; destino?: string | null },
  cuentas: Map<string, CuentaSigma>,
  areaAgencia: string | null,
): boolean {
  if (i.imp && esPercepcion(i.imp)) return false;
  // Personal imputado a activaciones estándar o a la agencia: tiene destino aunque no tenga presupuesto.
  if (i.destino) return false;
  if (!i.cuenta_id) return true;
  const c = cuentas.get(i.cuenta_id);
  if (!c) return true;
  return !!c.area_id && c.area_id !== areaAgencia && !i.presupuesto_id;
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

/** manual = costo real cargado a mano en la línea (Costos reales por línea); null si no se cargó. */
export type LineaEerr = { id: string; rubroId: string | null; concepto: string; costo: number; manual?: number | null };
/** todo = la fila va al presupuesto entero (la factura no detalla línea por línea). */
/** rubro = sin línea, va a ese rubro (repartida entre sus líneas): el personal va a «Personal». */
export type ItemEerr = { neto: number; linea_id: string | null; todo?: boolean; rubro?: string | null };

export type FilaEerr = { rubroId: string | null; presupuestado: number; real: number; facturas: number; pendientes: number };

/**
 * Costo presupuestado contra real por rubro. Lo real de cada línea es lo de sus facturas de compra; si no tiene,
 * lo cargado a mano en la línea; si tampoco, cuenta lo presupuestado y queda "pendiente".
 * Las facturas sin línea van a "No presupuestado".
 */
export function eerrPorRubro(lineas: LineaEerr[], items: ItemEerr[]) {
  const porLinea = new Map<string, number>();
  let sinLinea = 0;
  let todo = 0;
  let sinCargar = 0;
  const aRubro = new Map<string, number>();
  const ids = new Set(lineas.map((l) => l.id));
  for (const i of items) {
    if (i.linea_id && ids.has(i.linea_id)) porLinea.set(i.linea_id, (porLinea.get(i.linea_id) ?? 0) + Number(i.neto));
    else if (i.rubro && lineas.some((l) => l.rubroId === i.rubro && l.costo > 0)) aRubro.set(i.rubro, (aRubro.get(i.rubro) ?? 0) + Number(i.neto));
    else if (i.todo) todo += Number(i.neto);
    else sinLinea += Number(i.neto);
  }
  /** Reparte un monto entre líneas, en proporción a lo presupuestado (sin centavos perdidos). */
  const repartir = (monto: number, entre: LineaEerr[]) => {
    const base = entre.reduce((s, l) => s + l.costo, 0);
    let resto = r2(monto);
    entre.forEach((l, k) => {
      const parte = k === entre.length - 1 ? resto : r2((monto * l.costo) / base);
      resto = r2(resto - parte);
      porLinea.set(l.id, r2((porLinea.get(l.id) ?? 0) + parte));
    });
  };
  // A un rubro (personal): entre sus líneas presupuestadas sin factura propia; si todas tienen, entre todas.
  for (const [rubro, monto] of aRubro) {
    const delRubro = lineas.filter((l) => l.rubroId === rubro && l.costo > 0);
    const libres = delRubro.filter((l) => !porLinea.has(l.id));
    repartir(monto, libres.length ? libres : delRubro);
  }
  // «Todo el presupuesto»: se reparte entre las líneas sin factura propia, en proporción a lo presupuestado
  // (sin centavos perdidos). Si no queda ninguna, cuenta como no presupuestado.
  if (todo) {
    const libres = lineas.filter((l) => !porLinea.has(l.id) && l.manual == null && l.costo > 0);
    if (!libres.length) sinLinea += todo;
    else repartir(todo, libres);
  }
  const filas = new Map<string | null, FilaEerr>();
  for (const l of lineas) {
    const f = filas.get(l.rubroId) ?? { rubroId: l.rubroId, presupuestado: 0, real: 0, facturas: 0, pendientes: 0 };
    f.presupuestado += l.costo;
    if (porLinea.has(l.id)) {
      f.real += porLinea.get(l.id)!;
      f.facturas += porLinea.get(l.id)!;
    } else if (l.manual != null) {
      f.real += l.manual;
    } else {
      f.real += l.costo;
      sinCargar += l.costo;
      if (l.costo > 0) f.pendientes += 1;
    }
    filas.set(l.rubroId, f);
  }
  const rubros = [...filas.values()].map((f) => ({ ...f, presupuestado: r2(f.presupuestado), real: r2(f.real), facturas: r2(f.facturas) }));
  const costoPresupuestado = r2(rubros.reduce((s, f) => s + f.presupuestado, 0));
  const costoReal = r2(rubros.reduce((s, f) => s + f.real, 0) + sinLinea);
  const conFactura = r2(rubros.reduce((s, f) => s + f.facturas, 0) + sinLinea);
  // Lo efectivamente cargado (sin contar lo presupuestado de las líneas pendientes).
  const cargado = r2(costoReal - sinCargar);
  return { rubros, noPresupuestado: r2(sinLinea), costoPresupuestado, costoReal, cargado, conFactura, pendientes: rubros.reduce((s, f) => s + f.pendientes, 0) };
}
