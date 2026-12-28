import { Suspense } from "react";
import { type PanelActivacion } from "@/components/panel-activaciones";
import { PanelVista } from "@/components/panel-vista";
import { createClient } from "@/lib/supabase/server";
import { calcularLinea, conTramo, costoLinea, lineaDesdeFila, paramsDeArea, redondear, resumenPresupuesto, type Estado } from "@/lib/presupuesto-calc";
import type { PanelFactura, PanelGasto, PanelPpto } from "@/lib/panel";
import { eerrPorRubro, esPercepcion, signo, textoCuenta } from "@/lib/compras";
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
  const [{ data: pres, error }, { data: facts }, { data: areas }, { data: listaRubros }, params, listaTramos, compras, cuentas, activ, horasActiv] = await Promise.all([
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
    supabase.from("facturas_compra_items").select("presupuesto_id, linea_id, neto, imp, cuenta_id, destino, facturas_compra(fecha, tipo)"),
    supabase.from("cuentas_sigma").select("id, codigo, subcuenta, nombre, area_id"),
    // Activaciones estándar (Personal): costo por cliente; si falta el SQL de Personal, no se muestran.
    supabase.from("facturas_compra_items").select("cliente_id, neto, clientes(nombre), facturas_compra(fecha, tipo)").eq("destino", "activaciones").not("cliente_id", "is", null),
    supabase.from("personal_trabajos").select("cliente_id, horas, personal_periodos(hasta)").eq("destino", "activaciones").not("cliente_id", "is", null),
  ]);
  // De la A a la Z (sin importar tildes ni mayúsculas, OTROS al final).
  ordenarPorNombre<{ nombre?: string | null; email?: string | null }>(areas);
  if (error) return <p className="text-red-700">{error.message}</p>;

  // Los totales de cada presupuesto se calculan acá; filtrar por mes, área y cliente se hace en el navegador.
  // Solo lo que es costo (las percepciones no); las notas de crédito restan.
  const items = (compras.error ? [] : (compras.data ?? []))
    .filter((i) => !esPercepcion(String(i.imp ?? "")))
    .map((i) => ({ ...i, neto: signo((i.facturas_compra as unknown as { tipo: string }).tipo) * Number(i.neto) }));
  const itemsDe = new Map<string, { neto: number; linea_id: string | null }[]>();
  for (const i of items) {
    if (!i.presupuesto_id) continue;
    itemsDe.set(i.presupuesto_id, [...(itemsDe.get(i.presupuesto_id) ?? []), { neto: Number(i.neto), linea_id: i.linea_id }]);
  }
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
      filas.flatMap((f, i) => (lineas[i].presupuestada === false ? [] : [{ id: f.id, rubroId: null, concepto: "", costo: costoLinea(lineas[i]) }])),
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

  const activaciones = new Map<string, PanelActivacion>();
  const fila = (mes: string, clienteId: string, cliente: string) => {
    const k = `${mes}|${clienteId}`;
    if (!activaciones.has(k)) activaciones.set(k, { mes, clienteId, cliente, horas: 0, costo: 0, venta: null });
    return activaciones.get(k)!;
  };
  for (const i of activ.error ? [] : (activ.data ?? [])) {
    const fc = i.facturas_compra as unknown as { fecha: string; tipo: string };
    const x = fila(String(fc.fecha).slice(0, 7), i.cliente_id as string, (i.clientes as unknown as { nombre: string } | null)?.nombre ?? "Cliente");
    x.costo = redondear(x.costo + signo(fc.tipo) * Number(i.neto));
  }
  for (const t of horasActiv.error ? [] : (horasActiv.data ?? [])) {
    const mes = String((t.personal_periodos as unknown as { hasta: string }).hasta).slice(0, 7);
    const x = activaciones.get(`${mes}|${t.cliente_id}`);
    if (x) x.horas += Number(t.horas);
  }

  return (
    <PanelVista
      pptos={pptos}
      facturas={facturas}
      areas={(areas ?? []).map((a) => ({ id: a.id, nombre: a.nombre, color: a.color as string | null, activo: a.activo !== false }))}
      hoy={hoy()}
      gastos={gastos}
      activaciones={[...activaciones.values()]}
    />
  );
}
