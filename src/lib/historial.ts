/**
 * Historial de precios de un concepto: cada vez que se cotizó (en qué presupuesto, a qué proveedor, a qué costo).
 * Funciones puras; la página trae las líneas.
 */
import { diasEntre } from "@/lib/formato";
import { redondear } from "@/lib/presupuesto-calc";

export type FilaHistorial = {
  /** AAAA-MM-DD (fecha de elaboración del presupuesto). */
  fecha: string;
  presupuestoId: string;
  codigo: string | null;
  titulo: string;
  estado: string;
  proveedor: string | null;
  cantidad: number | null;
  /** Costo por unidad (o por pieza en las líneas por medida). */
  costoUnitario: number;
  /** Solo en las líneas por medida. */
  costoM2: number | null;
  base: number | null; // metros
  altura: number | null; // metros
  markup: number | null;
};

type LineaCruda = {
  precio_unitario?: number | string | null;
  cantidad?: number | string | null;
  horas?: number | string | null;
  dias?: number | string | null;
  cotizacion_total?: number | string | null;
  base?: number | string | null;
  altura?: number | string | null;
  markup_aplicado?: number | string | null;
  markup?: number | string | null;
  proveedor?: string | null;
};
const n = (v: number | string | null | undefined) => (v == null || v === "" ? null : Number(v));

/** Pasa una línea guardada a una fila del historial (null si no tiene costo). */
export function filaHistorial(
  l: LineaCruda,
  p: { id: string; codigo: string | null; titulo: string; estado: string; fecha: string },
): FilaHistorial | null {
  const cantidad = n(l.cantidad);
  const piezas = cantidad && cantidad > 0 ? cantidad : 1;
  const total = n(l.cotizacion_total);
  const base = n(l.base);
  const altura = n(l.altura);
  let costoUnitario: number | null;
  let costoM2: number | null = null;
  if (total != null) {
    costoUnitario = total / piezas;
    if (base && altura) costoM2 = total / (base * altura * piezas);
  } else {
    const precio = n(l.precio_unitario);
    if (precio == null) return null;
    // Costo de una unidad: precio × horas × días (la cantidad es lo que se multiplica después).
    costoUnitario = precio * (n(l.horas) ?? 1) * (n(l.dias) ?? 1);
  }
  if (!costoUnitario) return null;
  return {
    fecha: p.fecha,
    presupuestoId: p.id,
    codigo: p.codigo,
    titulo: p.titulo,
    estado: p.estado,
    proveedor: l.proveedor?.trim() || null,
    cantidad,
    costoUnitario: redondear(costoUnitario),
    costoM2: costoM2 == null ? null : redondear(costoM2),
    base,
    altura,
    markup: n(l.markup_aplicado) ?? n(l.markup),
  };
}

/** Resumen arriba del historial: último costo, el más barato de los últimos 6 meses y cuánto cambió. */
export function resumenHistorial(filas: FilaHistorial[], hoy: string) {
  const orden = [...filas].sort((a, b) => b.fecha.localeCompare(a.fecha));
  const ultima = orden[0] ?? null;
  // Se compara por m² si todas las del último proveedor lo tienen (Trade); si no, por unidad.
  const valor = (f: FilaHistorial, porM2: boolean) => (porM2 ? f.costoM2 ?? f.costoUnitario : f.costoUnitario);
  const porM2 = !!ultima && ultima.costoM2 != null;
  const recientes = orden.filter((f) => diasEntre(f.fecha, hoy) <= 183 && (!porM2 || f.costoM2 != null));
  const masBarata = recientes.length ? recientes.reduce((a, b) => (valor(b, porM2) < valor(a, porM2) ? b : a)) : null;
  // Variación del mismo proveedor que la última: contra su cotización más vieja de los últimos 6 meses.
  const delProveedor = recientes.filter((f) => f.proveedor === ultima?.proveedor);
  const primera = delProveedor[delProveedor.length - 1];
  const variacionPct =
    ultima && primera && primera !== ultima && valor(primera, porM2)
      ? redondear(((valor(ultima, porM2) - valor(primera, porM2)) / valor(primera, porM2)) * 100)
      : null;
  return { ultima, masBarata, primera: variacionPct != null ? primera : null, variacionPct, porM2, filas: orden };
}
