/**
 * Compras ↔ Sigma: el cuerpo de ImportCompras y lo que se trae de Sigma (cuentas y proveedores). Funciones puras.
 */
import {
  CATEGORIA,
  CUENTA_IVA,
  codigoCuenta,
  lineasIva,
  SUCURSAL,
  tipoSigma,
  totalesCompra,
  type CuentaSigma,
  type ItemCompra,
} from "@/lib/compras";

export type CompraParaSigma = {
  id: string;
  empresa: string;
  proveedor_sigma: string | null;
  tipo: string;
  numero: string;
  fecha: string;
  observaciones: string | null;
  items: Pick<ItemCompra, "cuenta_id" | "descripcion" | "neto" | "imp">[];
};

const corto = (s: string | null | undefined, n: number) => (s?.trim() ? s.trim().slice(0, n) : undefined);

/** Arma el cuerpo de ImportCompras (o el motivo por el que no se puede mandar). */
/** «Quo presupuestos · INGRID» (Sigma acepta hasta 60 caracteres). */
export function endpointCompra(quien?: string | null): string {
  const nombre = (quien ?? "").trim().replace(/\s+/g, " ");
  return nombre ? `Quo presupuestos · ${nombre}`.slice(0, 60) : "Quo presupuestos";
}

export function cuerpoImportCompras(
  f: CompraParaSigma,
  cuentas: Map<string, Pick<CuentaSigma, "codigo" | "subcuenta">>,
  /** Quién la manda desde la app: Sigma lo muestra en la columna Endpoint de «Ingresar compras (API)». */
  quien?: string | null,
): { ok: true; cuerpo: Record<string, unknown> } | { ok: false; mensaje: string } {
  if (!f.proveedor_sigma) return { ok: false, mensaje: "El proveedor no está en Sigma: elegilo de la lista (Configuración → Traer proveedores de Sigma)." };
  if (f.numero.trim().length > 20) return { ok: false, mensaje: "El número de comprobante tiene más de 20 caracteres." };
  const filas = f.items.filter((i) => Number(i.neto));
  if (!filas.length) return { ok: false, mensaje: "La factura no tiene montos." };
  const contable: Record<string, unknown>[] = [];
  for (const i of filas) {
    const c = i.cuenta_id ? cuentas.get(i.cuenta_id) : undefined;
    if (!c) return { ok: false, mensaje: "Hay una fila sin cuenta de Sigma." };
    if (Number(i.neto) < 0) return { ok: false, mensaje: "Los montos van en positivo (las notas de crédito restan solas)." };
    contable.push({ monto: Number(i.neto), cuenta: codigoCuenta(c), tipoImpuesto: i.imp, ...(corto(i.descripcion, 100) ? { observacion: corto(i.descripcion, 100) } : {}) });
  }
  for (const l of lineasIva(filas)) contable.push({ monto: l.monto, cuenta: String(CUENTA_IVA), tipoImpuesto: l.imp });
  return {
    ok: true,
    cuerpo: {
      id: `quo-compra-${f.id}`,
      endpoint: endpointCompra(quien),
      empresa: f.empresa,
      sucursal: SUCURSAL,
      categoria: CATEGORIA,
      proveedorId: f.proveedor_sigma,
      fechaFactura: f.fecha,
      total: totalesCompra(filas).total,
      tipoComprobante: tipoSigma(f.tipo),
      codigoComprobante: f.tipo,
      numeroComprobante: f.numero.trim(),
      ...(corto(f.observaciones, 80) ? { observacion: corto(f.observaciones, 80) } : {}),
      contable,
    },
  };
}

/* ---------- Traer de Sigma ---------- */

/** Movimiento contable de ExportMovimientosContables (solo lo que se usa). */
export type MovimientoSigma = {
  comprobanteId: string | null;
  cuentaContable: number;
  cuentaNombre: string | null;
  subCuenta: string | null;
  subCuentaNombre: string | null;
  debito: number;
};

/** Área (por prefijo) de las cuentas de resultado: cada CMV es de su área; el resto de gastos, de Agencia. */
export function prefijoArea(codigo: number): string | null {
  if (codigo === 70006) return "TM";
  if (codigo === 70005) return "BTL";
  if (codigo === 70007) return "PE";
  return codigo >= 70000 ? "AG" : null;
}

/** Percepciones que se cargan en compras (cuentas patrimoniales que sí se traen). */
const PERCEPCIONES = new Set([8007, 8013]);

export type CuentaTraida = { codigo: number; cuenta: string; subcuenta: number | null; nombre: string; prefijo: string | null };

/**
 * Las cuentas que usaron en facturas de proveedores (comprobante PRFA, al debe): las de resultado (70000 en adelante)
 * y las de percepciones. Sin repetir.
 */
export function cuentasDeMovimientos(movs: MovimientoSigma[]): CuentaTraida[] {
  const res = new Map<string, CuentaTraida>();
  for (const m of movs) {
    if (m.comprobanteId !== "PRFA" || !(m.debito > 0)) continue;
    const codigo = Number(m.cuentaContable);
    if (!(codigo >= 70000 || PERCEPCIONES.has(codigo))) continue;
    const sub = m.subCuenta?.trim() ? Number(m.subCuenta) : null;
    if (sub != null && !Number.isInteger(sub)) continue;
    const cuenta = (m.cuentaNombre ?? "").trim() || String(codigo);
    const clave = `${codigo}-${sub ?? ""}`;
    if (!res.has(clave)) res.set(clave, { codigo, cuenta, subcuenta: sub, nombre: (m.subCuentaNombre ?? "").trim() || cuenta, prefijo: prefijoArea(codigo) });
  }
  return [...res.values()].sort((a, b) => a.codigo - b.codigo || (a.subcuenta ?? -1) - (b.subcuenta ?? -1));
}

export type FacturaCompraSigma = { proveedorId: string; proveedorNombre: string; proveedorCuit: string | null; fechaFactura: string };

/** Proveedores de las facturas de compra de Sigma (el nombre y CUIT de la más nueva de cada uno). */
export function proveedoresDeFacturas(fcs: FacturaCompraSigma[]) {
  const res = new Map<string, { sigma_id: string; nombre: string; cuit: string | null; fecha: string }>();
  for (const f of fcs) {
    const id = f.proveedorId?.trim();
    if (!id) continue;
    const prev = res.get(id);
    if (!prev || f.fechaFactura > prev.fecha) res.set(id, { sigma_id: id, nombre: f.proveedorNombre.trim(), cuit: f.proveedorCuit?.trim() || null, fecha: f.fechaFactura });
  }
  return [...res.values()].map((p) => ({ sigma_id: p.sigma_id, nombre: p.nombre, cuit: p.cuit }));
}
