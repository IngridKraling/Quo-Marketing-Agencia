import type { LineaHistorial } from "@/lib/propuesta";
import "server-only";
import type { ClaseMedio, MedioProveedor } from "@/lib/medios-proveedor";
import { createClient } from "@/lib/supabase/server";
import { numONull, type Estado, type ModoRubro, type Origen, type Parametros, type RubroInfo, type TramoArea } from "@/lib/presupuesto-calc";
import type { Referencia } from "@/lib/medidas";
import type { ProveedorRubros } from "@/lib/opciones";
import { alfabetico, ordenarPorNombre, type Marca } from "@/lib/opciones";

export type Concepto = {
  id: string;
  rubro_id: string;
  nombre: string;
  unidad: string | null;
  origen: Origen;
  tarifa: number | null;
  proveedor: string | null;
  markup: number | null;
  /** Áreas en las que el concepto se carga solo al crear un presupuesto. */
  por_defecto_areas: string[];
  cantidad_def: number | null;
  horas_def: number | null;
  dias_def: number | null;
  /** Áreas en las que este concepto no se ofrece (ej. Promotoras en Trade). */
  areas_ocultas: string[];
};
export type Opcion = { id: string; nombre: string };
export type Catalogo = {
  parametros: Parametros & { ivaPct: number };
  rubros: RubroInfo[];
  /** Tramos de markup de todas las áreas (se filtran con paramsDeArea según el área del presupuesto). */
  tramos: TramoArea[];
  conceptos: Concepto[];
  /** Proveedores activos con los rubros en que trabajan (vacío = sin asignar). */
  proveedores: ProveedorRubros[];
  /** conEvento = false: el área no hace eventos (Trade) y no muestra "Fecha del evento". */
  areas: (Opcion & { conEvento: boolean })[];
  clientes: (Opcion & { codigo?: string | null })[];
  marcas: Marca[];
  responsables: string[];
  /** Emisoras y soportes de los proveedores activos (se cargan en Proveedores). */
  medios: MedioProveedor[];
};


export const UNIDADES = ["Hora", "Unidad", "Día", "Jornada", "Servicio"];

export async function parametros(): Promise<Parametros & { ivaPct: number }> {
  const supabase = await createClient();
  const [{ data: p }, { data: imp }] = await Promise.all([
    supabase.from("parametros").select("*").maybeSingle(),
    supabase.from("impuestos_venta").select("porcentaje").eq("activo", true),
  ]);
  return {
    markupDefault: Number(p?.markup_default ?? 1.4),
    impuestosPct: (imp ?? []).reduce((s, i) => s + Number(i.porcentaje), 0),
    margenMinimoPct: Number(p?.margen_minimo_pct ?? 20),
    ivaPct: Number(p?.iva_pct ?? 21),
  };
}

/** Tramos de markup por área (Trade: según el costo total del presupuesto). */
export async function tramos(): Promise<TramoArea[]> {
  const supabase = await createClient();
  const { data } = await supabase.from("markup_tramos").select("area_id, hasta, markup");
  return (data ?? []).map((t) => ({ areaId: t.area_id, hasta: numONull(t.hasta), markup: Number(t.markup) }));
}

/** Líneas por medida de todos los presupuestos (menos cancelados), para comparar costos y markups. */
export async function referenciasMedidas(): Promise<Referencia[]> {
  const supabase = await createClient();
  const { data } = await supabase
    .from("presupuesto_lineas")
    .select("concepto_id, concepto, proveedor, base, altura, cantidad, cotizacion_total, markup_aplicado, presupuesto_id, presupuestos!inner(codigo, estado, fecha_elaboracion)")
    .not("cotizacion_total", "is", null)
    .is("orden_publicidad", null)
    .eq("presupuestada", true)
    .neq("presupuestos.estado", "cancelado")
    .is("presupuestos.eliminado_at", null);
  return (data ?? []).map((l) => {
    const p = l.presupuestos as unknown as { codigo: string | null; estado: Estado; fecha_elaboracion: string | null };
    return {
      conceptoId: l.concepto_id,
      concepto: l.concepto,
      proveedor: l.proveedor,
      base: numONull(l.base),
      altura: numONull(l.altura),
      piezas: numONull(l.cantidad),
      cotizacionTotal: numONull(l.cotizacion_total),
      markupAplicado: numONull(l.markup_aplicado),
      presupuestoId: l.presupuesto_id,
      codigo: p.codigo,
      estado: p.estado,
      fecha: p.fecha_elaboracion,
    };
  });
}

/** Líneas de los presupuestos anteriores (menos cancelados y eliminados), para proponer lo que suelen llevar. */
export async function historialLineas(): Promise<LineaHistorial[]> {
  const supabase = await createClient();
  const { data } = await supabase
    .from("presupuesto_lineas")
    .select(
      "rubro_id, concepto_id, concepto, observaciones, origen, proveedor, unidad, precio_unitario, cantidad, horas, dias, markup, markup_concepto, base, altura, cotizacion_total, presupuesto_id, presupuestos!inner(cliente_id, area_id, fecha_elaboracion, estado)",
    )
    .is("orden_publicidad", null)
    .eq("presupuestada", true)
    .neq("presupuestos.estado", "cancelado")
    .is("presupuestos.eliminado_at", null);
  return (data ?? []).map((l) => {
    const p = l.presupuestos as unknown as { cliente_id: string | null; area_id: string | null; fecha_elaboracion: string | null };
    return {
      presupuestoId: l.presupuesto_id,
      clienteId: p.cliente_id,
      areaId: p.area_id,
      fecha: p.fecha_elaboracion,
      rubro_id: l.rubro_id,
      concepto_id: l.concepto_id,
      concepto: l.concepto,
      observaciones: null,
      origen: l.origen,
      proveedor: l.proveedor,
      unidad: l.unidad,
      precio_unitario: numONull(l.precio_unitario),
      cantidad: numONull(l.cantidad),
      horas: numONull(l.horas),
      dias: numONull(l.dias),
      markup: numONull(l.markup),
      markup_concepto: numONull(l.markup_concepto),
      base: numONull(l.base),
      altura: numONull(l.altura),
      cotizacion_total: numONull(l.cotizacion_total),
    };
  });
}

/** Todo lo que necesitan el editor y la carga de costos reales. */
export async function catalogo(): Promise<Catalogo> {
  const supabase = await createClient();
  const [params, listaTramos, rubros, conceptos, proveedores, areas, clientes, marcas, responsables, medios] = await Promise.all([
    parametros(),
    tramos(),
    supabase.from("rubros").select("id, nombre, alerta_sin_cotizar, revisar_si_se_usa, area_id, por_medida, modo").eq("activo", true).order("orden"),
    supabase.from("conceptos").select("*, proveedores(nombre)").eq("activo", true).order("nombre"),
    supabase.from("proveedores").select("nombre, proveedor_rubros(rubro_id)").eq("activo", true).order("nombre"),
    supabase.from("areas").select("id, nombre, con_evento").eq("activo", true).order("orden"),
    supabase.from("clientes").select("id, nombre, codigo").eq("activo", true).order("nombre"),
    supabase.from("marcas").select("cliente_id, nombre").eq("activo", true).order("nombre"),
    supabase.from("responsables").select("nombre").eq("activo", true).order("nombre"),
    supabase.from("proveedor_medios").select("id, clase, nombre, tipo, provincia, medida, proveedores(nombre, activo)"),
  ]);
  // De la A a la Z (sin importar tildes ni mayúsculas, OTROS al final).
  ordenarPorNombre(rubros.data, conceptos.data, proveedores.data, areas.data);
  return {
    parametros: params,
    tramos: listaTramos,
    rubros: (rubros.data ?? []).map((r) => ({
      id: r.id,
      nombre: r.nombre,
      alertaSinCotizar: r.alerta_sin_cotizar,
      revisarSiSeUsa: r.revisar_si_se_usa,
      areaId: r.area_id,
      modo: (r.modo ?? (r.por_medida ? "medida" : "estandar")) as ModoRubro,
      porMedida: r.modo === "medida" || r.modo === "unidad" || (!r.modo && r.por_medida),
    })),
    conceptos: (conceptos.data ?? []).map((c) => ({
      id: c.id,
      rubro_id: c.rubro_id,
      nombre: c.nombre,
      unidad: c.unidad,
      origen: c.origen,
      tarifa: numONull(c.tarifa),
      proveedor: (c.proveedores as { nombre: string } | null)?.nombre ?? null,
      markup: numONull(c.markup),
      por_defecto_areas: (c.por_defecto_areas as string[] | null) ?? [],
      cantidad_def: numONull(c.cantidad_def),
      horas_def: numONull(c.horas_def),
      dias_def: numONull(c.dias_def),
      areas_ocultas: (c.areas_ocultas as string[] | null) ?? [],
    })),
    proveedores: (proveedores.data ?? []).map((p) => ({
      nombre: p.nombre,
      rubroIds: ((p.proveedor_rubros as { rubro_id: string }[] | null) ?? []).map((r) => r.rubro_id),
    })),
    areas: (areas.data ?? []).map((a) => ({ id: a.id, nombre: a.nombre, conEvento: a.con_evento !== false })),
    clientes: (clientes.data ?? []).sort((a, b) => alfabetico(a.nombre, b.nombre)),
    marcas: (marcas.data ?? []).sort((a, b) => alfabetico(a.nombre, b.nombre)),
    responsables: (responsables.data ?? []).map((r) => r.nombre).sort(alfabetico),
    // Si la tabla todavía no existe (falta correr el SQL), el editor sigue andando sin la lista.
    medios: (medios.error ? [] : (medios.data ?? []))
      .map((m) => ({ ...m, prov: m.proveedores as unknown as { nombre: string; activo: boolean } | null }))
      .filter((m) => m.prov?.activo)
      .map((m) => ({
        id: m.id as string,
        proveedor: m.prov!.nombre,
        clase: m.clase as ClaseMedio,
        nombre: m.nombre as string,
        tipo: m.tipo as string | null,
        provincia: m.provincia as string | null,
        medida: m.medida as string | null,
      }))
      .sort((a, b) => alfabetico(a.provincia ?? "", b.provincia ?? "") || alfabetico(a.nombre, b.nombre)),
  };
}
