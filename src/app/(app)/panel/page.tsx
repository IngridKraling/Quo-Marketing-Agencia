import { Suspense } from "react";
import { PanelVista } from "@/components/panel-vista";
import { createClient } from "@/lib/supabase/server";
import { calcularLinea, conTramo, costoReal, lineaDesdeFila, paramsDeArea, resumenPresupuesto, type Estado } from "@/lib/presupuesto-calc";
import type { PanelFactura, PanelPpto } from "@/lib/panel";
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
  const [{ data: pres, error }, { data: facts }, { data: areas }, { data: listaRubros }, params, listaTramos] = await Promise.all([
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
  ]);
  // De la A a la Z (sin importar tildes ni mayúsculas, OTROS al final).
  ordenarPorNombre<{ nombre?: string | null; email?: string | null }>(areas);
  if (error) return <p className="text-red-700">{error.message}</p>;

  // Los totales de cada presupuesto se calculan acá; filtrar por mes, área y cliente se hace en el navegador.
  const nombreRubro = new Map((listaRubros ?? []).map((r) => [r.id as string, r.nombre as string]));
  const pptos: PanelPpto[] = (pres ?? []).map((p) => {
    const filas = p.presupuesto_lineas as (Parameters<typeof lineaDesdeFila>[0] & { proveedor?: string | null })[];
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
    const reales = lineas.map(costoReal).filter((x): x is number => x != null);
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
      costoReal: reales.length ? reales.reduce((s, x) => s + x, 0) : null,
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

  return <PanelVista pptos={pptos} facturas={facturas} areas={(areas ?? []).map((a) => ({ id: a.id, nombre: a.nombre, color: a.color as string | null, activo: a.activo !== false }))} hoy={hoy()} />;
}
