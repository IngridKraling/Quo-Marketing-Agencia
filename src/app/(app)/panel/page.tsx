import { Suspense } from "react";
import { PanelVista } from "@/components/panel-vista";
import { createClient } from "@/lib/supabase/server";
import { calcularLinea, conTramo, costoLinea, costoReal, lineaDesdeFila, paramsDeArea, redondear, resumenPresupuesto, type Estado } from "@/lib/presupuesto-calc";
import type { PanelFactura, PanelGasto, PanelPpto } from "@/lib/panel";
import { eerrPorRubro, esPercepcion, signo, textoCuenta, type ItemEerr } from "@/lib/compras";
import { costoPersonal } from "@/lib/servicios/costo-personal";
import { parametros, tramos } from "@/lib/servicios/datos";
import { hoy } from "@/lib/formato";
import { ordenarPorNombre } from "@/lib/opciones";

export default function Page() {
  return (
    <Suspense fallback={<p className="text-sm text-zinc-500">Cargando…</p>}>
      <Datos />
    </Suspense>
  );
}

/** Fecha y hora → AAAA-MM-DD en hora de Argentina. */
const diaAR = new Intl.DateTimeFormat("en-CA", { timeZone: "America/Argentina/Buenos_Aires" });
const dia = (iso: string | null) => (iso ? diaAR.format(new Date(iso)) : null);

async function Datos() {
  const supabase = await createClient();
  const [{ data: pres, error }, { data: facts }, { data: areas }, { data: listaRubros }, params, listaTramos, compras, cuentas] = await Promise.all([
    supabase
      .from("presupuestos")
      .select(
        "id, codigo, titulo, marca, estado, area_id, fecha_elaboracion, fecha_evento, fecha_envio, fecha_certificacion, aprobado_at, markup_tramo_fijo, clientes(nombre), presupuesto_lineas(*)",
      )
      .is("eliminado_at", null),
    supabase.from("presupuesto_facturas").select("presupuesto_id, importe_neto, periodo, fc_numero, pagada, fecha_fc, fecha_cobro"),
    supabase.from("areas").select("id, nombre, orden, color, activo").order("orden"),
    supabase.from("rubros").select("id, nombre"),
    parametros(),
    tramos(),
    // Compras: si todavía no se corrió su SQL, el Panel sigue andando (sin costos reales ni gastos de Agencia).
    supabase.from("facturas_compra_items").select("*, facturas_compra(fecha, tipo)"),
    supabase.from("cuentas_sigma").select("id, codigo, subcuenta, nombre, area_id"),
  ]);
  // De la A a la Z (sin importar tildes ni mayúsculas, OTROS al final).
  ordenarPorNombre<{ nombre?: string | null; email?: string | null }>(areas);
  if (error) return <p className="text-red-700">{error.message}</p>;

  // Los totales de cada presupuesto se calculan acá; filtrar por mes, área y cliente se hace en el navegador.
  // Solo lo que es costo (las percepciones no); las notas de crédito restan.
  const items = (compras.error ? [] : (compras.data ?? []))
    .filter((i) => !esPercepcion(String(i.imp ?? "")))
    .map((i) => ({ ...i, neto: signo((i.facturas_compra as unknown as { tipo: string }).tipo) * Number(i.neto) }));
  // Personal: sus facturas van al rubro Personal y las horas imputadas sin factura cuentan desde ya (estimado).
  const cp = await costoPersonal(supabase);
  const itemsDe = new Map<string, ItemEerr[]>();
  for (const i of items) {
    if (!i.presupuesto_id) continue;
    const rubro = !i.linea_id && i.cuenta_id && cp.cuentasPersonal.has(i.cuenta_id) ? cp.rubroPersonal : null;
    itemsDe.set(i.presupuesto_id, [...(itemsDe.get(i.presupuesto_id) ?? []), { neto: Number(i.neto), linea_id: i.linea_id, todo: !!(i as { todo_presupuesto?: boolean }).todo_presupuesto, rubro }]);
  }
  for (const [pid, monto] of cp.estimado) if (monto > 0) itemsDe.set(pid, [...(itemsDe.get(pid) ?? []), { neto: monto, linea_id: null, rubro: cp.rubroPersonal }]);
  // Gastos generales de Agencia: compras con cuenta de Agencia que no son de ningún presupuesto.
  const agencia = (areas ?? []).find((a) => a.nombre.trim().toLowerCase() === "agencia")?.id;
  const cuentaDe = new Map((cuentas.error ? [] : (cuentas.data ?? [])).map((c) => [c.id as string, c]));
  // El personal imputado a «Agencia (interno)» también es gasto general (aunque la cuenta sea la de la liquidación).
  const gastos: PanelGasto[] = items
    .filter((i) => !i.presupuesto_id && (i.destino === "agencia" || (!i.destino && i.cuenta_id && cuentaDe.get(i.cuenta_id)?.area_id === agencia)))
    .map((i) => {
      if (i.destino === "agencia" || !i.cuenta_id) return { mes: String((i.facturas_compra as unknown as { fecha: string }).fecha).slice(0, 7), cuenta: "Personal · Agencia (interno)", neto: Number(i.neto) };
      const c = cuentaDe.get(i.cuenta_id!)!;
      return { mes: String((i.facturas_compra as unknown as { fecha: string }).fecha).slice(0, 7), cuenta: textoCuenta({ codigo: Number(c.codigo), subcuenta: c.subcuenta == null ? null : Number(c.subcuenta), nombre: c.nombre }), neto: Number(i.neto) };
    });

  const nombreRubro = new Map((listaRubros ?? []).map((r) => [r.id as string, r.nombre as string]));
  const pptos: PanelPpto[] = (pres ?? []).map((p) => {
    const filas = p.presupuesto_lineas as (Parameters<typeof lineaDesdeFila>[0] & { id: string; proveedor?: string | null })[];
    const lineas = filas.map(lineaDesdeFila);
    const paramsArea = paramsDeArea(params, listaTramos, p.area_id, p.markup_tramo_fijo);
    const r = resumenPresupuesto(lineas, [], paramsArea);
    // Panel nivel 2: venta y contribución por rubro, y costo por proveedor.
    const pTramo = conTramo(lineas, paramsArea);
    const porRubro = new Map<string, { nombre: string; venta: number; contribucion: number }>();
    const porProveedor = new Map<string, { nombre: string; costo: number }>();
    filas.forEach((f, i) => {
      if (lineas[i].presupuestada === false) return;
      const c = calcularLinea(lineas[i], pTramo);
      const rubro = (f.rubro_id && nombreRubro.get(f.rubro_id)) || "Sin rubro";
      const x = porRubro.get(rubro) ?? { nombre: rubro, venta: 0, contribucion: 0 };
      x.venta += c.venta;
      x.contribucion += c.contribucion;
      porRubro.set(rubro, x);
      const prov = f.proveedor?.trim() || "Sin proveedor";
      const y = porProveedor.get(prov) ?? { nombre: prov, costo: 0 };
      y.costo += c.costo;
      porProveedor.set(prov, y);
    });
    // Costo real: lo de las facturas de compra; las líneas sin factura cuentan con lo presupuestado.
    const eerr = eerrPorRubro(
      filas.map((f, i) => ({ id: f.id, rubroId: f.rubro_id ?? null, concepto: "", costo: lineas[i].presupuestada === false ? 0 : costoLinea(lineas[i]), manual: costoReal(lineas[i]) })),
      itemsDe.get(p.id) ?? [],
    );
    return {
      id: p.id,
      codigo: p.codigo,
      titulo: p.titulo,
      cliente: (p.clientes as unknown as { nombre: string } | null)?.nombre ?? null,
      marca: p.marca,
      areaId: p.area_id,
      estado: p.estado as Estado,
      venta: r.venta,
      contribucion: r.contribucion,
      impuestos: r.impuestos,
      costoReal: eerr.costoReal,
      costoSinFactura: redondear(eerr.costoReal - eerr.conFactura),
      fechaElaboracion: p.fecha_elaboracion,
      aprobadoAt: dia(p.aprobado_at),
      fechaEvento: p.fecha_evento,
      fechaCertificacion: p.fecha_certificacion,
      fechaEnvio: p.fecha_envio,
      rubros: [...porRubro.values()],
      proveedores: [...porProveedor.values()],
    };
  });
  const facturas: PanelFactura[] = (facts ?? []).map((f) => ({
    presupuestoId: f.presupuesto_id,
    importe: Number(f.importe_neto),
    periodo: f.periodo ? String(f.periodo).slice(0, 7) : "",
    facturada: !!f.fc_numero?.trim(),
    pagada: !!f.pagada,
    fechaFc: f.fecha_fc ? String(f.fecha_fc).slice(0, 10) : null,
    fechaCobro: f.fecha_cobro ? String(f.fecha_cobro).slice(0, 10) : null,
  }));

  return (
    <PanelVista
      pptos={pptos}
      facturas={facturas}
      areas={(areas ?? []).map((a) => ({ id: a.id, nombre: a.nombre, color: a.color as string | null, activo: a.activo !== false }))}
      hoy={hoy()}
      gastos={gastos}
    />
  );
}
