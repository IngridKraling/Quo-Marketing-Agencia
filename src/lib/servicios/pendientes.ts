import "server-only";
import { createClient } from "@/lib/supabase/server";
import { estaCongelado, lineaDesdeFila, paramsDeArea, resumenPresupuesto, type Estado } from "@/lib/presupuesto-calc";
import { calcularPendientes, type PendCompra, type PendFactura, type PendPpto } from "@/lib/pendientes";
import { itemSinAsignar, signo, totalesCompra, type CuentaSigma } from "@/lib/compras";
import { parametros, tramos } from "@/lib/servicios/datos";
import { hoy } from "@/lib/formato";

const diaAR = new Intl.DateTimeFormat("en-CA", { timeZone: "America/Argentina/Buenos_Aires" });
const dia = (iso: string | null) => (iso ? diaAR.format(new Date(iso)) : null);

/**
 * Datos de la pestaña Pendientes. Con conVenta = false no se traen las líneas (más liviano: solo para contar,
 * por ejemplo el numerito del menú).
 */
/** Último día de las órdenes de publicidad del presupuesto (si tiene). */
function finDeCampana(lineas: { orden_publicidad?: { hasta?: string } | null }[] | undefined): string | null {
  const fechas = (lineas ?? []).map((l) => l.orden_publicidad?.hasta).filter((x): x is string => !!x).sort();
  return fechas.at(-1) ?? null;
}

export async function datosPendientes(conVenta = true) {
  const supabase = await createClient();
  const campos =
    "id, codigo, titulo, marca, estado, area_id, markup_tramo_fijo, aprobado_at, fecha_envio, fecha_evento, fecha_certificacion, costos_cerrados_at, clientes(nombre), presupuesto_facturas(*)" +
    (conVenta ? ", presupuesto_lineas(*)" : ", presupuesto_lineas(orden_publicidad)");
  const [{ data, error }, params, listaTramos, docs, compras, cuentas, ag] = await Promise.all([
    supabase.from("presupuestos").select(campos).is("eliminado_at", null),
    conVenta ? parametros() : Promise.resolve(null),
    conVenta ? tramos() : Promise.resolve(null),
    // Documentos para el cliente sin terminar (si todavía no se corrió el SQL, no hay).
    supabase.from("documentos_cliente").select("presupuesto_id, updated_at").eq("terminado", false),
    // Compras (si todavía no se corrió su SQL, no hay).
    supabase
      .from("facturas_compra")
      .select("id, proveedor_nombre, tipo, numero, fecha, facturas_compra_items(cuenta_id, presupuesto_id, neto, imp, destino), facturas_compra_cuotas(id, numero, vencimiento, importe, pagada)"),
    supabase.from("cuentas_sigma").select("id, codigo, cuenta, subcuenta, nombre, area_id"),
    supabase.from("areas").select("id").eq("prefijo", "AG").maybeSingle(),
  ]);
  if (error) throw new Error(error.message);
  const docSinTerminar = new Map(((docs.error ? [] : docs.data) ?? []).map((d) => [d.presupuesto_id as string, dia(d.updated_at as string)]));
  type Fila = Record<string, unknown> & { id: string; area_id: string | null; presupuesto_facturas: Record<string, unknown>[]; presupuesto_lineas?: Parameters<typeof lineaDesdeFila>[0][] };
  const filas = (data ?? []) as unknown as Fila[];
  const pptos: PendPpto[] = filas.map((p) => ({
    id: p.id,
    codigo: p.codigo as string | null,
    titulo: p.titulo as string,
    cliente: (p.clientes as { nombre: string } | null)?.nombre ?? null,
    marca: p.marca as string | null,
    estado: p.estado as Estado,
    venta: conVenta && params && listaTramos
      ? resumenPresupuesto((p.presupuesto_lineas ?? []).map(lineaDesdeFila), [], paramsDeArea(params, listaTramos, p.area_id, p.markup_tramo_fijo as number | null)).venta
      : 0,
    aprobadoAt: dia(p.aprobado_at as string | null),
    fechaEnvio: p.fecha_envio as string | null,
    fechaEvento: p.fecha_evento as string | null,
    fechaFin: finDeCampana(p.presupuesto_lineas as { orden_publicidad?: { hasta?: string } | null }[] | undefined),
    fechaCertificacion: p.fecha_certificacion as string | null,
    documentoSinTerminar: docSinTerminar.get(p.id) ?? null,
    costosCerrados: !!p.costos_cerrados_at,
  }));
  const todas: (PendFactura & { sumadaA: string | null; aprobado: boolean })[] = filas.flatMap((p) =>
    p.presupuesto_facturas.map((f) => ({
      id: f.id as string,
      presupuestoId: p.id,
      orden: Number(f.orden ?? 0),
      partes: p.presupuesto_facturas.length,
      importe: Number(f.importe_neto),
      oc: (f.oc_numero as string | null) ?? null,
      fc: (f.fc_numero as string | null) ?? null,
      ocPedidos: ((f.oc_pedidos as string[] | null) ?? []).map((d) => String(d).slice(0, 10)),
      pagada: !!f.pagada,
      fcEnviada: !!f.fc_enviada,
      comentarios: (f.comentarios as string | null) ?? null,
      periodo: f.periodo ? String(f.periodo).slice(0, 7) : null,
      fechaFc: f.fecha_fc ? String(f.fecha_fc).slice(0, 10) : null,
      sumadaA: (f.sumada_a as string | null | undefined) ?? null,
      aprobado: estaCongelado(p.estado as Estado),
    })),
  );
  // Agregados aprobados sumados a la factura del original: cuentan dentro de esa fila (una sola OC y una sola FC).
  const ids = new Set(todas.map((f) => f.id));
  const sumada = (f: (typeof todas)[number]) => f.aprobado && !!f.sumadaA && f.sumadaA !== f.id && ids.has(f.sumadaA);
  const extra = new Map<string, number>();
  for (const f of todas.filter(sumada)) extra.set(f.sumadaA!, (extra.get(f.sumadaA!) ?? 0) + f.importe);
  const facturas: PendFactura[] = todas
    .filter((f) => !sumada(f))
    .map((f) => {
      const { sumadaA, aprobado, ...resto } = f;
      void sumadaA;
      void aprobado;
      return { ...resto, importe: Math.round((f.importe + (extra.get(f.id) ?? 0)) * 100) / 100 };
    });
  const mapaCuentas = new Map(((cuentas.error ? [] : cuentas.data) ?? []).map((c) => [c.id as string, c as CuentaSigma]));
  const listaCompras: PendCompra[] = ((compras.error ? [] : compras.data) ?? []).map((c) => {
    const items = c.facturas_compra_items as { cuenta_id: string | null; presupuesto_id: string | null; neto: number; imp: string; destino: string | null }[];
    return {
      id: c.id,
      proveedor: c.proveedor_nombre,
      numero: `${c.tipo} ${c.numero}`,
      fecha: c.fecha,
      total: signo(c.tipo) * totalesCompra(items).total,
      items: items.length,
      sinAsignar: items.filter((i) => itemSinAsignar(i, mapaCuentas, ag.data?.id ?? null)).length,
      cuotas: (c.facturas_compra_cuotas as { id: string; numero: number; vencimiento: string | null; importe: number; pagada: boolean }[]).map((q) => ({
        ...q,
        importe: Number(q.importe),
      })),
    };
  });
  return { pptos, facturas, compras: listaCompras, hoy: hoy() };
}

/** Cuántos pendientes hay (para el numerito del menú). */
export async function contarPendientes() {
  try {
    const d = await datosPendientes(false);
    return calcularPendientes(d.pptos, d.facturas, d.hoy, d.compras).total;
  } catch {
    return 0;
  }
}
