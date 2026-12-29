/**
 * Estado de cuenta leído de Sigma (funciones puras).
 *   · Clientes: facturas de la agencia sin cobrar (FA5/FAC5 de la empresa 0001), por cliente, con días desde la factura.
 *   · Proveedores: facturas de compra con saldo de las empresas 0001 y 0003, solo los de la agencia.
 *   · Cuotas de Compras que en Sigma ya figuran pagadas.
 */
import { diasEntre } from "@/lib/formato";
import { esDeLaAgencia, textoFc, type FacturaVentaSigma } from "./ventas";

export type FacturaImpaga = FacturaVentaSigma & { pendientePago: number; clienteNombre: string };

/** Lo que usamos de ExportFacturasCompra. */
export type FacturaCompraPendiente = {
  id: number;
  empresa: string;
  fechaFactura: string;
  fechaVencimiento: string | null;
  comprobanteTipo: string;
  comprobanteLetra: string;
  comprobanteNumero: string;
  proveedorId: string;
  proveedorNombre: string;
  total: number;
  pendiente: number;
  estado: string;
  items: { articuloId: string | null }[] | null;
};

export type Tramo = "verde" | "ambar" | "rojo";
/** Días de una deuda: hasta 30 bien, de 30 a 45 reclamar, más de 45 atrasada (igual que Cobranzas). */
export const tramoDias = (d: number): Tramo => (d >= 45 ? "rojo" : d >= 30 ? "ambar" : "verde");

const r2 = (n: number) => Math.round(n * 100) / 100;
const cli = (id: string) => id.trim().padStart(6, "0");

export type FilaCliente = {
  clienteId: string;
  nombre: string;
  saldo: number;
  masVieja: number;
  facturas: { sigmaId: number; fc: string; fecha: string; total: number; saldo: number; dias: number; presupuesto: { id: string; codigo: string | null; titulo: string } | null }[];
};

export function cuentasClientes(
  impagas: FacturaImpaga[],
  hoy: string,
  presupuestoDe: (clienteId: string, numero: number) => { id: string; codigo: string | null; titulo: string } | null = () => null,
) {
  const porCliente = new Map<string, FilaCliente>();
  for (const f of impagas) {
    if (!esDeLaAgencia(f) || f.estado === "anulada" || !(Number(f.pendientePago) > 0.5)) continue;
    const id = cli(f.clienteId);
    const fila = porCliente.get(id) ?? { clienteId: id, nombre: f.clienteNombre?.trim() || id, saldo: 0, masVieja: 0, facturas: [] };
    const dias = Math.max(0, diasEntre(f.fecha, hoy));
    fila.facturas.push({ sigmaId: f.id, fc: textoFc(f), fecha: f.fecha, total: Number(f.totalComprobante), saldo: Number(f.pendientePago), dias, presupuesto: presupuestoDe(id, Number(f.comprobanteNumero)) });
    fila.saldo = r2(fila.saldo + Number(f.pendientePago));
    fila.masVieja = Math.max(fila.masVieja, dias);
    porCliente.set(id, fila);
  }
  const filas = [...porCliente.values()].map((f) => ({ ...f, facturas: f.facturas.sort((a, b) => b.dias - a.dias) })).sort((a, b) => b.saldo - a.saldo);
  const todas = filas.flatMap((f) => f.facturas);
  const suma = (t: Tramo) => r2(todas.filter((x) => tramoDias(x.dias) === t).reduce((s, x) => s + x.saldo, 0));
  return { filas, total: r2(todas.reduce((s, x) => s + x.saldo, 0)), cantidad: todas.length, verde: suma("verde"), ambar: suma("ambar"), rojo: suma("rojo") };
}

/** Artículo de mercadería (el otro negocio): todo lo que no sea el genérico 9999. */
const esMercaderia = (f: FacturaCompraPendiente) => (f.items ?? []).some((i) => i.articuloId && i.articuloId.trim() !== "9999");

export type FilaProveedor = {
  proveedorId: string;
  nombre: string;
  saldo: number;
  vencido: number;
  facturas: { sigmaId: number; empresa: string; comprobante: string; fecha: string; vence: string | null; total: number; saldo: number; diasVencida: number | null }[];
};

/**
 * Proveedores de la agencia (empresas 0001 y 0003): los que tienen facturas cargadas desde la app y los que no venden
 * mercadería (artículos que no sean el genérico 9999). Los marcados «no es de la agencia» van aparte (ocultos).
 */
export function cuentasProveedores(pendientes: FacturaCompraPendiente[], hoy: string, cargadosEnApp: Set<string>, fuera: Set<string>) {
  const prov = (id: string) => id.trim().padStart(5, "0");
  const mercaderia = new Set(pendientes.filter(esMercaderia).map((f) => prov(f.proveedorId)));
  const deLaAgencia = (f: FacturaCompraPendiente) => cargadosEnApp.has(prov(f.proveedorId)) || !mercaderia.has(prov(f.proveedorId));
  const porProv = new Map<string, FilaProveedor>();
  for (const f of pendientes) {
    if (!["0001", "0003"].includes(f.empresa) || !deLaAgencia(f) || Math.abs(Number(f.pendiente)) < 0.5) continue;
    const id = prov(f.proveedorId);
    const fila = porProv.get(id) ?? { proveedorId: id, nombre: f.proveedorNombre?.trim() || id, saldo: 0, vencido: 0, facturas: [] };
    const vence = f.fechaVencimiento || null;
    const diasVencida = vence ? diasEntre(vence, hoy) : null;
    const saldo = Number(f.pendiente);
    fila.facturas.push({ sigmaId: f.id, empresa: f.empresa, comprobante: `${f.comprobanteTipo.trim()} ${f.comprobanteLetra.trim()} ${f.comprobanteNumero.trim()}`, fecha: f.fechaFactura, vence, total: Number(f.total), saldo, diasVencida });
    fila.saldo = r2(fila.saldo + saldo);
    if (diasVencida != null && diasVencida > 0) fila.vencido = r2(fila.vencido + saldo);
    porProv.set(id, fila);
  }
  const todas = [...porProv.values()].map((f) => ({ ...f, facturas: f.facturas.sort((a, b) => a.fecha.localeCompare(b.fecha)) })).sort((a, b) => b.saldo - a.saldo);
  const filas = todas.filter((f) => !fuera.has(f.proveedorId));
  const ocultos = todas.filter((f) => fuera.has(f.proveedorId));
  const facturas = filas.flatMap((f) => f.facturas);
  const estaSemana = r2(facturas.filter((x) => x.diasVencida != null && x.diasVencida <= 0 && x.diasVencida >= -7).reduce((s, x) => s + x.saldo, 0));
  return { filas, ocultos, total: r2(filas.reduce((s, f) => s + f.saldo, 0)), vencido: r2(filas.reduce((s, f) => s + f.vencido, 0)), estaSemana, cantidad: facturas.length };
}

/** Número de comprobante comparable: «0001-00001234» y «0001-0000001234» → «1-1234». */
export const claveComprobante = (n: string) => n.split(/\D+/).filter(Boolean).map((x) => String(Number(x))).join("-");

export type FacturaCompraApp = { id: string; empresa: string; proveedorSigma: string | null; numero: string; cuotasSinPagar: string[] };

/**
 * Facturas de Compras con cuotas sin pagar que en Sigma ya no tienen saldo → sus cuotas se marcan pagadas.
 * `conSaldo` son las facturas de compra pendientes en Sigma; `enSigma`, todas las del período (para saber que existe).
 */
export function comprasPagadasEnSigma(app: FacturaCompraApp[], enSigma: FacturaCompraPendiente[]): string[] {
  const clave = (empresa: string, prov: string, numero: string) => `${empresa}|${prov.trim().padStart(5, "0")}|${claveComprobante(numero)}`;
  const sigma = new Map(enSigma.map((f) => [clave(f.empresa, f.proveedorId, f.comprobanteNumero), f]));
  return app
    .filter((f) => f.cuotasSinPagar.length && f.proveedorSigma)
    .filter((f) => {
      const s = sigma.get(clave(f.empresa, f.proveedorSigma!, f.numero));
      return !!s && (s.estado === "pagada" || Math.abs(Number(s.pendiente)) < 0.5);
    })
    .map((f) => f.id);
}

