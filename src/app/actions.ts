"use server";

import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { z } from "zod";
import { createAdminClient, createClient } from "@/lib/supabase/server";
import {
  ESTADOS,
  MODOS_RUBRO,
  conTramo,
  costoLinea,
  erroresParaAprobar,
  lineaVacia,
  estaCongelado,
  lineaDesdeFila,
  markupAplicado,
  paramsDeArea,
  resumenPresupuesto,
  type Estado,
} from "@/lib/presupuesto-calc";
import { catalogo, parametros, tramos } from "@/lib/servicios/datos";
import { construirImportFactura, configFacturacionDesdeEnv } from "@/lib/sigma/factura";
import { SigmaError, sigmaExportAll, sigmaRequest } from "@/lib/sigma/client";
import { sincronizarClientesSigma, sincronizarProveedoresSigma } from "@/lib/servicios/sync";
import { aLinea } from "@/lib/lineas";
import { hoy } from "@/lib/formato";
import { codigoAgregado } from "@/lib/agregados";
import { COMPROBANTES, EMPRESAS, esPercepcion, IMPS, sumarMeses } from "@/lib/compras";
import { cuentasDeMovimientos, cuerpoImportCompras, type MovimientoSigma } from "@/lib/compras-sigma";
import { errorCostosCerrados } from "@/lib/servicios/costos-cerrados";
import { asociarPorOc, cobradasEnSigma, detalleFactura, libresSigma, sugerirFc, type FacturaVentaSigma, type FilaCruce, type LibreSigma, type Sugerencia } from "@/lib/sigma/ventas";
import { claveConcepto, claveDocumento, claveRazonSocial, repetido } from "@/lib/duplicados";
import { claveComprobante, comprasPagadasEnSigma, type FacturaCompraPendiente } from "@/lib/sigma/cuentas";

export type Resultado = { ok: boolean; mensaje: string } | null;

async function db() {
  const supabase = await createClient();
  const { data } = await supabase.auth.getClaims();
  if (!data?.claims) redirect("/login");
  return supabase;
}

const num = z.coerce.number().finite();
/** Número opcional: "" o null → null. */
const numOpc = z.preprocess((v) => (v === "" || v == null ? null : v), z.coerce.number().finite().nullable());
const textoOpc = z.preprocess((v) => (typeof v === "string" && v.trim() === "" ? null : v), z.string().trim().nullable());
const uuidOpc = z.preprocess((v) => (v === "" ? null : v), z.string().uuid().nullable());
/** Checkbox: en un form de edición, si no viene es false; en uno de alta (sin id), true. */
const activoDe = (form: FormData) => (form.get("activo") != null ? true : !form.get("id"));
const error = (mensaje: string) => ({ ok: false, mensaje });

/* ======================= Presupuestos ======================= */

const medioOrdenSchema = z.object({
  id: z.string().min(1),
  plaza: z.string().trim(),
  tipo: z.enum(["radio", "tv"]).optional(),
  proveedor: z.string().trim().nullable(),
  radio: z.string().trim(),
  horario: z.string().trim(),
  duracion: z.number().min(0, "La duración no puede ser negativa").nullable(),
  costoSeg: z.number().min(0, "El costo por segundo no puede ser negativo").nullable(),
  markup: z.number().positive("El markup tiene que ser mayor que 0").nullable(),
  ventaSegManual: z.number().min(0, "La venta por segundo no puede ser negativa").nullable(),
  pases: z.record(z.string().regex(/^\d{4}-\d{2}-\d{2}$/), z.number().int().min(0, "Los pases no pueden ser negativos")),
});
const ordenSchema = z.object({
  campana: z.string().trim(),
  desde: z.string().regex(/^\d{4}-\d{2}-\d{2}$/, "Completá la fecha de inicio de la orden"),
  hasta: z.string().regex(/^\d{4}-\d{2}-\d{2}$/, "Completá la fecha de fin de la orden"),
  comisionPct: z.number().min(0, "La comisión no puede ser negativa").max(100, "La comisión no puede pasar el 100 %"),
  /** Tope del cliente para el plan (venta sin IVA). */
  tope: z.number().min(0, "El tope no puede ser negativo").nullable().optional(),
  medios: z.array(medioOrdenSchema),
});

const lineaSchema = z.object({
  id: z.string().uuid(),
  rubro_id: uuidOpc,
  concepto_id: uuidOpc,
  concepto: z.string().trim().min(1, "Cada línea necesita un concepto"),
  observaciones: textoOpc,
  origen: z.enum(["propio", "proveedor", "personal"]),
  proveedor: textoOpc,
  unidad: textoOpc,
  precio_unitario: numOpc.refine((v) => v == null || v >= 0, "Los precios no pueden ser negativos"),
  cantidad: numOpc.refine((v) => v == null || v >= 0, "Las cantidades no pueden ser negativas"),
  horas: numOpc.refine((v) => v == null || v >= 0, "Las horas no pueden ser negativas"),
  dias: numOpc.refine((v) => v == null || v >= 0, "Los días no pueden ser negativos"),
  markup: numOpc.refine((v) => v == null || v > 0, "El markup tiene que ser mayor que 0"),
  markup_concepto: numOpc,
  // Líneas por medida (Trade)
  base: numOpc.refine((v) => v == null || v > 0, "La base tiene que ser mayor que 0").optional(),
  altura: numOpc.refine((v) => v == null || v > 0, "La altura tiene que ser mayor que 0").optional(),
  cotizacion_total: numOpc.refine((v) => v == null || v >= 0, "La cotización no puede ser negativa").optional(),
  markup_ref_presupuesto_id: uuidOpc.optional(),
  /** Proyectos especiales → Plan de medios: la orden de publicidad de la que salen el costo y la venta. */
  orden_publicidad: ordenSchema.nullable().optional(),
});
export type LineaInput = z.infer<typeof lineaSchema>;

const presupuestoSchema = z.object({
  id: z.string().uuid().optional(),
  cliente_id: uuidOpc,
  marca: textoOpc,
  titulo: z.string().trim().min(1, "Completá el proyecto / evento"),
  area_id: uuidOpc,
  responsable: textoOpc,
  fecha_elaboracion: z.string().regex(/^\d{4}-\d{2}-\d{2}$/, "Completá la fecha de elaboración"),
  fecha_evento: textoOpc,
  /** Último día del evento cuando dura varios días (vacío = un solo día). */
  fecha_evento_hasta: textoOpc.optional(),
  lugar: textoOpc.optional(),
  /** Se completa sola al pasar a Enviado; se puede corregir a mano. */
  fecha_envio: textoOpc.optional(),
  notas: textoOpc,
  lineas: z.array(lineaSchema),
});
export type PresupuestoInput = z.infer<typeof presupuestoSchema>;

export async function guardarPresupuesto(input: PresupuestoInput): Promise<{ ok: boolean; mensaje: string; id?: string }> {
  const parsed = presupuestoSchema.safeParse(input);
  if (!parsed.success) return error(parsed.error.issues[0]?.message ?? "Datos inválidos");
  const { id, lineas: lineasRecibidas, ...cabecera } = parsed.data;
  // Un presupuesto nuevo nunca reutiliza ids de línea: si no, el upsert movería líneas de otro presupuesto.
  const conIds = id ? lineasRecibidas : lineasRecibidas.map((l) => ({ ...l, id: crypto.randomUUID() }));
  const supabase = await db();
  // Si mientras se armaba se eliminó un concepto del catálogo (ej. cambios recuperados del navegador), la línea
  // queda con su texto y precio pero sin el vínculo, en vez de fallar al guardar.
  const idsConcepto = [...new Set(conIds.map((l) => l.concepto_id).filter((x): x is string => !!x))];
  const { data: existentes } = idsConcepto.length ? await supabase.from("conceptos").select("id").in("id", idsConcepto) : { data: [] };
  const hay = new Set((existentes ?? []).map((c) => c.id as string));
  const lineas = conIds.map((l) => (l.concepto_id && !hay.has(l.concepto_id) ? { ...l, concepto_id: null } : l));

  let presupuestoId = id;
  let markupTramoFijo: number | null = null;
  if (presupuestoId) {
    const { data: actual } = await supabase.from("presupuestos").select("estado, markup_tramo_fijo").eq("id", presupuestoId).single();
    markupTramoFijo = actual?.markup_tramo_fijo ?? null;
    if (actual && estaCongelado(actual.estado)) return error("La versión está aprobada: creá una nueva versión para cambiarla");
    const { error: e } = await supabase.from("presupuestos").update(cabecera).eq("id", presupuestoId);
    if (e) return error(e.message);
  } else {
    if (!cabecera.cliente_id || !cabecera.area_id) return error("Elegí cliente y área: se usan para el ID del proyecto");
    const { data, error: e } = await supabase.from("presupuestos").insert({ ...cabecera, estado: "borrador" }).select("id").single();
    if (e) return error(e.message);
    presupuestoId = data.id as string;
  }

  // Las líneas presupuestadas se reemplazan; los gastos no presupuestados no se tocan desde acá.
  const ids = lineas.map((l) => l.id);
  if (id && ids.length) {
    const { data: ajenas } = await supabase.from("presupuesto_lineas").select("id").in("id", ids).neq("presupuesto_id", id).limit(1);
    if (ajenas?.length) return error("Hay líneas que pertenecen a otro presupuesto. Recargá la página y volvé a intentar.");
  }
  let borrar = supabase.from("presupuesto_lineas").delete().eq("presupuesto_id", presupuestoId).eq("presupuestada", true);
  if (ids.length) borrar = borrar.not("id", "in", `(${ids.join(",")})`);
  const del = await borrar;
  if (del.error) return error(del.error.message);
  if (lineas.length) {
    // Se guarda el markup con el que quedó cada línea (tramo incluido) para compararlo en presupuestos futuros.
    const [paramsBase, listaTramos] = await Promise.all([parametros(), tramos()]);
    const pCalc = conTramo(lineas.map(aLinea), paramsDeArea(paramsBase, listaTramos, cabecera.area_id, markupTramoFijo));
    const up = await supabase.from("presupuesto_lineas").upsert(
      lineas.map((l, orden) => ({
        ...l,
        orden,
        presupuesto_id: presupuestoId,
        presupuestada: true,
        markup_aplicado: markupAplicado(aLinea(l), pCalc),
      })),
    );
    if (up.error) return error(up.error.message);
  }

  revalidatePath("/presupuestos");
  revalidatePath(`/presupuestos/${presupuestoId}`);
  return { ok: true, mensaje: "Presupuesto guardado", id: presupuestoId };
}

export async function aprobarPresupuesto(id: string): Promise<Resultado> {
  const supabase = await db();
  const [{ data: p }, cat] = await Promise.all([
    supabase.from("presupuestos").select("*, presupuesto_lineas(*)").eq("id", id).single(),
    catalogo(),
  ]);
  if (!p) return error("Presupuesto no encontrado");
  if (estaCongelado(p.estado)) return error("Esta versión ya está aprobada");
  const todas = p.presupuesto_lineas as (Parameters<typeof lineaDesdeFila>[0] & { id: string; concepto: string; orden: number })[];
  // Las líneas que quedaron vacías (cantidad 0 o sin precio) se quitan en vez de frenar la aprobación.
  const vacias = todas.filter((f) => lineaVacia(lineaDesdeFila(f)));
  const filas = todas.filter((f) => !vacias.includes(f));
  if (!filas.some((f) => f.presupuestada)) return error("No se puede aprobar: el presupuesto no tiene líneas completas");
  const porMedida = new Set(cat.rubros.filter((r) => r.porMedida).map((r) => r.id));
  const lineas = filas.map((f) => ({
    ...lineaDesdeFila(f),
    concepto: f.concepto,
    proveedor: (f as { proveedor?: string | null }).proveedor ?? null,
    porMedida: !!f.rubro_id && porMedida.has(f.rubro_id),
  }));
  const errores = erroresParaAprobar(lineas);
  if (errores.length) return error(`No se puede aprobar: ${errores.join(" · ")}`);

  // Se guardan los parámetros con el tramo ya resuelto, para que la versión aprobada no cambie después.
  const params = conTramo(lineas, paramsDeArea(cat.parametros, cat.tramos, p.area_id, p.markup_tramo_fijo));
  const resumen = resumenPresupuesto(lineas, cat.rubros, params);
  if (vacias.length) {
    const d = await supabase.from("presupuesto_lineas").delete().in("id", vacias.map((f) => f.id));
    if (d.error) return error(d.error.message);
  }
  // Cabecera sin las líneas (la versión guarda solo las líneas que quedaron).
  const cabecera = Object.fromEntries(Object.entries(p).filter(([k]) => k !== "presupuesto_lineas"));
  const presupuesto_lineas = filas;
  const ahora = new Date().toISOString();
  const v = await supabase.from("presupuesto_versiones").upsert(
    {
      presupuesto_id: id,
      version: p.version,
      aprobado_at: ahora,
      datos: {
        cabecera,
        lineas: [...presupuesto_lineas].filter((l: { presupuestada: boolean }) => l.presupuestada).sort((a: { orden: number }, b: { orden: number }) => a.orden - b.orden),
        totales: { costo: resumen.costo, venta: resumen.venta, impuestos: resumen.impuestos, contribucion: resumen.contribucion, margenPct: resumen.margenPct },
        parametros: params,
      },
    },
    { onConflict: "presupuesto_id,version" },
  );
  if (v.error) return error(v.error.message);
  const u = await supabase.from("presupuestos").update({ estado: "aprobado", aprobado_at: ahora }).eq("id", id);
  if (u.error) return error(u.error.message);

  // Pasa a Facturación: una fila con el importe neto. Si ya había (nueva versión) y todavía no se facturó
  // ni se dividió, se actualiza el importe.
  const { data: filas_fc } = await supabase.from("presupuesto_facturas").select("id, fc_numero").eq("presupuesto_id", id);
  if (!filas_fc?.length) {
    await supabase.from("presupuesto_facturas").insert({ presupuesto_id: id, importe_neto: resumen.venta });
  } else if (filas_fc.length === 1 && !filas_fc[0].fc_numero) {
    await supabase.from("presupuesto_facturas").update({ importe_neto: resumen.venta }).eq("id", filas_fc[0].id);
  }
  await vincularAgregados(supabase, id);
  revalidatePath("/facturacion");
  revalidatePath("/presupuestos");
  revalidatePath(`/presupuestos/${id}`);
  const quitadas = vacias.length ? ` · se quitaron ${vacias.length} línea(s) vacía(s): ${[...new Set(vacias.map((f) => f.concepto))].join(", ")}` : "";
  return { ok: true, mensaje: `Versión ${p.version} aprobada y congelada${quitadas}` };
}

/**
 * Vuelve un presupuesto aprobado a "Enviado" para poder editarlo de nuevo (por ejemplo, para cambiar precios).
 * Solo si todavía no tiene FC N° ni facturas registradas. Sus filas de Facturación (OC, comentarios) se conservan:
 * mientras no esté aprobado no aparecen en Facturación, y al volver a aprobarlo se actualiza el importe.
 */
export async function desaprobarPresupuesto(id: string): Promise<Resultado> {
  const supabase = await db();
  const { data: p } = await supabase.from("presupuestos").select("estado").eq("id", id).single();
  if (!p) return error("Presupuesto no encontrado");
  if (!estaCongelado(p.estado)) return error("El presupuesto no está aprobado");
  const [{ data: partes }, { count: sigma }, { count: control }] = await Promise.all([
    supabase.from("presupuesto_facturas").select("fc_numero").eq("presupuesto_id", id),
    supabase.from("facturas").select("id", { count: "exact", head: true }).eq("presupuesto_id", id),
    supabase.from("facturacion").select("id", { count: "exact", head: true }).eq("presupuesto_id", id),
  ]);
  if ((partes ?? []).some((f) => !!f.fc_numero?.trim()) || sigma || control) {
    return error("Ya tiene factura: no se puede desaprobar. Para corregir el proveedor usá Corregir proveedores.");
  }
  const { error: e } = await supabase.from("presupuestos").update({ estado: "enviado", aprobado_at: null }).eq("id", id);
  if (e) return error(e.message);
  // Si es un agregado, deja de sumarse a la factura del original (al volver a aprobarlo se vuelve a sumar).
  await supabase.from("presupuesto_facturas").update({ sumada_a: null }).eq("presupuesto_id", id);
  for (const r of ["/presupuestos", "/facturacion", "/panel", `/presupuestos/${id}`]) revalidatePath(r);
  return { ok: true, mensaje: "Presupuesto desaprobado: volvió a Enviado y se puede editar" };
}

/**
 * Corrige el proveedor y las observaciones de las líneas de un presupuesto (también aprobado), sin tocar precios,
 * venta ni facturación. También se corrige la copia de la versión aprobada.
 */
export async function corregirProveedores(
  id: string,
  cambios: { id: string; proveedor: string | null; observaciones: string | null }[],
): Promise<Resultado> {
  const parsed = z
    .array(z.object({ id: z.string().uuid(), proveedor: textoOpc, observaciones: textoOpc }))
    .safeParse(cambios);
  if (!parsed.success) return error("Datos inválidos");
  if (!parsed.data.length) return { ok: true, mensaje: "No había cambios" };
  const supabase = await db();
  for (const c of parsed.data) {
    const { error: e } = await supabase
      .from("presupuesto_lineas")
      .update({ proveedor: c.proveedor, observaciones: c.observaciones })
      .eq("id", c.id)
      .eq("presupuesto_id", id);
    if (e) return error(e.message);
  }
  // La copia de la versión aprobada (la que se ve en Versiones) también lleva el proveedor corregido.
  const { data: p } = await supabase.from("presupuestos").select("version").eq("id", id).single();
  if (p) {
    const { data: v } = await supabase.from("presupuesto_versiones").select("id, datos").eq("presupuesto_id", id).eq("version", p.version).maybeSingle();
    const datos = v?.datos as { lineas?: { id: string; proveedor?: string | null; observaciones?: string | null }[] } | null;
    if (v && datos?.lineas) {
      const porId = new Map(parsed.data.map((c) => [c.id, c]));
      const lineas = datos.lineas.map((l) => (porId.has(l.id) ? { ...l, proveedor: porId.get(l.id)!.proveedor, observaciones: porId.get(l.id)!.observaciones } : l));
      await supabase.from("presupuesto_versiones").update({ datos: { ...datos, lineas } }).eq("id", v.id);
    }
  }
  revalidatePath(`/presupuestos/${id}`);
  return { ok: true, mensaje: `Proveedores corregidos (${parsed.data.length} ${parsed.data.length === 1 ? "línea" : "líneas"})` };
}

/**
 * Nueva versión de un presupuesto ENVIADO (el cliente pidió cambios): guarda una copia de la versión que se
 * mandó (se ve en Versiones → Ver) y abre la siguiente en borrador, con las mismas líneas para modificar.
 * Los aprobados no tienen versiones nuevas.
 */
export async function crearNuevaVersion(id: string): Promise<Resultado> {
  const supabase = await db();
  const [{ data: p }, cat] = await Promise.all([
    supabase.from("presupuestos").select("*, presupuesto_lineas(*)").eq("id", id).single(),
    catalogo(),
  ]);
  if (!p) return error("Presupuesto no encontrado");
  if (p.estado !== "enviado") return error("Solo se crea una versión nueva de un presupuesto Enviado");
  const filas = p.presupuesto_lineas as (Parameters<typeof lineaDesdeFila>[0] & { orden: number; presupuestada: boolean })[];
  const lineas = filas.map(lineaDesdeFila);
  const params = conTramo(lineas, paramsDeArea(cat.parametros, cat.tramos, p.area_id, p.markup_tramo_fijo));
  const resumen = resumenPresupuesto(lineas, cat.rubros, params);
  const cabecera = Object.fromEntries(Object.entries(p).filter(([k]) => k !== "presupuesto_lineas"));
  const v = await supabase.from("presupuesto_versiones").upsert(
    {
      presupuesto_id: id,
      version: p.version,
      aprobado_at: new Date().toISOString(), // fecha en que se guardó esta versión
      datos: {
        estado: "enviado",
        cabecera,
        lineas: filas.filter((l) => l.presupuestada).sort((a, b) => a.orden - b.orden),
        totales: { costo: resumen.costo, venta: resumen.venta, impuestos: resumen.impuestos, contribucion: resumen.contribucion, margenPct: resumen.margenPct },
        parametros: params,
      },
    },
    { onConflict: "presupuesto_id,version" },
  );
  if (v.error) return error(v.error.message);
  // Trade: la versión nueva mantiene el markup del tramo de la versión 1 aunque el costo cambie de rango.
  const { error: e } = await supabase
    .from("presupuestos")
    .update({ estado: "borrador", version: p.version + 1, markup_tramo_fijo: p.markup_tramo_fijo ?? params.markupTramo ?? null })
    .eq("id", id);
  if (e) return error(e.message);
  revalidatePath("/presupuestos");
  revalidatePath(`/presupuestos/${id}`);
  return { ok: true, mensaje: `Se guardó la versión ${p.version} como enviada. Estás editando la versión ${p.version + 1}.` };
}

/**
 * El cliente aprueba una versión anterior (ej. se mandó la v2 pero aprueba la v1): se guarda la versión actual
 * tal como está (para no perderla), se vuelven a cargar las líneas de la versión elegida y se aprueba esa.
 */
export async function aprobarVersion(id: string, version: number): Promise<Resultado> {
  const supabase = await db();
  const [{ data: p }, { data: v }, cat] = await Promise.all([
    supabase.from("presupuestos").select("*, presupuesto_lineas(*)").eq("id", id).single(),
    supabase.from("presupuesto_versiones").select("datos").eq("presupuesto_id", id).eq("version", version).maybeSingle(),
    catalogo(),
  ]);
  if (!p) return error("Presupuesto no encontrado");
  if (estaCongelado(p.estado)) return error("El presupuesto ya está aprobado");
  if (!v) return error(`No se encontró la versión ${version}`);
  if (version === p.version) return aprobarPresupuesto(id);

  // 1) Guardar la versión actual tal como está.
  const filas = p.presupuesto_lineas as (Parameters<typeof lineaDesdeFila>[0] & { orden: number; presupuestada: boolean })[];
  const lineas = filas.map(lineaDesdeFila);
  const params = conTramo(lineas, paramsDeArea(cat.parametros, cat.tramos, p.area_id, p.markup_tramo_fijo));
  const resumen = resumenPresupuesto(lineas, cat.rubros, params);
  const cabecera = Object.fromEntries(Object.entries(p).filter(([k]) => k !== "presupuesto_lineas"));
  const g = await supabase.from("presupuesto_versiones").upsert(
    {
      presupuesto_id: id,
      version: p.version,
      aprobado_at: new Date().toISOString(),
      datos: {
        estado: p.estado === "enviado" ? "enviado" : "borrador",
        cabecera,
        lineas: filas.filter((l) => l.presupuestada).sort((a, b) => a.orden - b.orden),
        totales: { costo: resumen.costo, venta: resumen.venta, impuestos: resumen.impuestos, contribucion: resumen.contribucion, margenPct: resumen.margenPct },
        parametros: params,
      },
    },
    { onConflict: "presupuesto_id,version" },
  );
  if (g.error) return error(g.error.message);

  // 2) Volver a cargar las líneas de la versión elegida (los gastos no presupuestados no se tocan).
  const delLineas = await supabase.from("presupuesto_lineas").delete().eq("presupuesto_id", id).eq("presupuestada", true);
  if (delLineas.error) return error(delLineas.error.message);
  const anteriores = ((v.datos as { lineas?: Record<string, unknown>[] }).lineas ?? []).map((l) => ({ ...l, presupuesto_id: id, presupuestada: true }));
  if (anteriores.length) {
    const ins = await supabase.from("presupuesto_lineas").insert(anteriores);
    if (ins.error) return error(ins.error.message);
  }
  const u = await supabase.from("presupuestos").update({ version }).eq("id", id);
  if (u.error) return error(u.error.message);

  // 3) Aprobar esa versión.
  const r = await aprobarPresupuesto(id);
  if (!r?.ok) return r;
  return { ok: true, mensaje: `Versión ${version} aprobada (la versión ${p.version} quedó guardada)` };
}

/** Cambios de estado que no son aprobar ni crear versión. */
export async function cambiarEstado(id: string, estado: Estado): Promise<Resultado> {
  if (!ESTADOS.includes(estado)) return error("Estado inválido");
  const supabase = await db();
  const { data: p } = await supabase.from("presupuestos").select("estado").eq("id", id).single();
  if (!p) return error("Presupuesto no encontrado");
  const congelado = estaCongelado(p.estado);
  // Volver a "Aprobado · Sin empezar" desde una etapa de ejecución está bien; aprobar uno sin aprobar, no (hay que validar).
  if (estado === "aprobado" && !congelado) return error("Para aprobar usá Aprobar y congelar (valida el presupuesto)");
  if (congelado && (estado === "borrador" || estado === "enviado")) return error("Para volver a editar, creá una nueva versión");
  if (!congelado && (estado === "en_ejecucion" || estado === "finalizado" || estado === "facturado")) {
    return error("Primero hay que aprobar el presupuesto");
  }
  // Al pasar a Enviado se guarda la fecha de envío (para contar los días sin respuesta).
  const cambios = estado === "enviado" && p.estado !== "enviado" ? { estado, fecha_envio: hoy() } : { estado };
  const { error: e } = await supabase.from("presupuestos").update(cambios).eq("id", id);
  if (e) return error(e.message);
  revalidatePath("/presupuestos");
  revalidatePath(`/presupuestos/${id}`);
  return { ok: true, mensaje: "Estado actualizado" };
}

/**
 * Trade: fecha de certificación (último paso de la ejecución). Se carga con el presupuesto ya aprobado y no cambia
 * el estado: se puede haber facturado antes o después.
 */
export async function guardarFechaCertificacion(id: string, fecha: string | null): Promise<Resultado> {
  if (fecha != null && !/^\d{4}-\d{2}-\d{2}$/.test(fecha)) return error("Fecha inválida");
  const supabase = await db();
  const { error: e } = await supabase.from("presupuestos").update({ fecha_certificacion: fecha }).eq("id", id);
  if (e) return error(e.message);
  revalidatePath("/presupuestos");
  revalidatePath(`/presupuestos/${id}`);
  revalidatePath("/panel");
  return { ok: true, mensaje: fecha ? "Fecha de certificación guardada" : "Fecha de certificación borrada" };
}

/** Cambia el nombre (proyecto / evento) de un presupuesto, esté o no aprobado. No toca nada más. */
export async function renombrarPresupuesto(id: string, titulo: string): Promise<Resultado> {
  const t = titulo.trim();
  if (!t) return error("Completá el nombre");
  const supabase = await db();
  const { error: e } = await supabase.from("presupuestos").update({ titulo: t }).eq("id", id);
  if (e) return error(e.message);
  for (const r of ["/presupuestos", "/facturacion", "/panel", `/presupuestos/${id}`]) revalidatePath(r);
  return { ok: true, mensaje: "Nombre cambiado" };
}

/* ======================= Papelera ======================= */

/** ¿Tiene algo ya facturado? (FC N° en Facturación o facturas registradas): entonces no se puede eliminar. */
async function motivoParaNoEliminar(supabase: Awaited<ReturnType<typeof db>>, id: string): Promise<string | null> {
  const [{ data: partes }, { count: sigma }, { count: control }] = await Promise.all([
    supabase.from("presupuesto_facturas").select("fc_numero").eq("presupuesto_id", id),
    supabase.from("facturas").select("id", { count: "exact", head: true }).eq("presupuesto_id", id),
    supabase.from("facturacion").select("id", { count: "exact", head: true }).eq("presupuesto_id", id),
  ]);
  if ((partes ?? []).some((f) => !!f.fc_numero?.trim())) return "Tiene FC N° cargado en Facturación: para eliminarlo, primero sacá el número de factura.";
  if (sigma || control) return "Tiene facturas registradas: no se puede eliminar.";
  return null;
}

/** Manda el presupuesto a la Papelera: deja de verse en Presupuestos, Facturación y Panel. */
export async function eliminarPresupuesto(id: string): Promise<Resultado> {
  const supabase = await db();
  const motivo = await motivoParaNoEliminar(supabase, id);
  if (motivo) return error(motivo);
  const { data: claims } = await supabase.auth.getClaims();
  const { error: e } = await supabase
    .from("presupuestos")
    .update({ eliminado_at: new Date().toISOString(), eliminado_por: (claims?.claims.sub as string | undefined) ?? null })
    .eq("id", id);
  if (e) return error(e.message);
  for (const r of ["/presupuestos", "/facturacion", "/panel", "/papelera", `/presupuestos/${id}`]) revalidatePath(r);
  return { ok: true, mensaje: "Presupuesto enviado a la Papelera" };
}

/** Saca el presupuesto de la Papelera, tal como estaba. */
export async function restaurarPresupuesto(id: string): Promise<Resultado> {
  const supabase = await db();
  const { error: e } = await supabase.from("presupuestos").update({ eliminado_at: null, eliminado_por: null }).eq("id", id);
  if (e) return error(e.message);
  for (const r of ["/presupuestos", "/facturacion", "/panel", "/papelera", `/presupuestos/${id}`]) revalidatePath(r);
  return { ok: true, mensaje: "Presupuesto restaurado" };
}

/** Borra para siempre un presupuesto que está en la Papelera (con sus líneas, versiones y filas de facturación). */
export async function eliminarDefinitivamente(id: string): Promise<Resultado> {
  const supabase = await db();
  const { data: p } = await supabase.from("presupuestos").select("eliminado_at").eq("id", id).maybeSingle();
  if (!p) return error("Presupuesto no encontrado");
  if (!p.eliminado_at) return error("Solo se borran definitivamente los presupuestos que están en la Papelera");
  const motivo = await motivoParaNoEliminar(supabase, id);
  if (motivo) return error(motivo);
  const { error: e } = await supabase.from("presupuestos").delete().eq("id", id);
  if (e) return error(e.message);
  revalidatePath("/papelera");
  return { ok: true, mensaje: "Presupuesto borrado definitivamente" };
}

/**
 * Copia un presupuesto como uno nuevo en borrador (versión 1, con su propio ID): mismos datos y líneas
 * presupuestadas, sin fechas de evento ni de envío, sin costos reales ni facturación.
 */
export async function duplicarPresupuesto(id: string): Promise<{ ok: boolean; mensaje: string; id?: string }> {
  const supabase = await db();
  const { data: p } = await supabase.from("presupuestos").select("*, presupuesto_lineas(*)").eq("id", id).single();
  if (!p) return error("Presupuesto no encontrado");
  const { data: nuevo, error: e } = await supabase
    .from("presupuestos")
    .insert({
      cliente_id: p.cliente_id,
      marca: p.marca,
      titulo: `${p.titulo} (copia)`,
      area_id: p.area_id,
      responsable: p.responsable,
      notas: p.notas,
      fecha_elaboracion: hoy(),
      estado: "borrador",
    })
    .select("id, codigo")
    .single();
  if (e) return error(e.message);
  type FilaLinea = Record<string, unknown> & { presupuestada: boolean };
  // Solo los datos del presupuesto: los costos reales y lo calculado al guardar no se copian.
  const copiar = [
    "rubro_id", "concepto_id", "concepto", "observaciones", "origen", "proveedor", "unidad", "precio_unitario", "cantidad",
    "horas", "dias", "markup", "markup_concepto", "base", "altura", "cotizacion_total", "markup_ref_presupuesto_id", "orden",
    "orden_publicidad",
  ];
  const lineas = (p.presupuesto_lineas as FilaLinea[])
    .filter((l) => l.presupuestada)
    .map((l) => ({
      ...Object.fromEntries(copiar.filter((k) => k in l).map((k) => [k, l[k]])),
      presupuesto_id: nuevo.id,
      presupuestada: true,
    }));
  if (lineas.length) {
    const ins = await supabase.from("presupuesto_lineas").insert(lineas);
    if (ins.error) {
      await supabase.from("presupuestos").delete().eq("id", nuevo.id);
      return error(ins.error.message);
    }
  }
  revalidatePath("/presupuestos");
  return { ok: true, mensaje: `Copia creada: ${nuevo.codigo ?? ""}`, id: nuevo.id as string };
}

/* ======================= Agregados ======================= */

/**
 * El cliente pidió algo más sobre un presupuesto enviado o aprobado: crea un presupuesto aparte (mismo cliente,
 * marca, área y responsable), con el ID del original + "-A1", "-A2"…, para cargarlo, mandarlo y aprobarlo solo.
 */
export async function crearAgregado(id: string): Promise<{ ok: boolean; mensaje: string; id?: string }> {
  const supabase = await db();
  const { data: p, error: e1 } = await supabase
    .from("presupuestos")
    .select("id, codigo, titulo, cliente_id, marca, area_id, responsable, estado, agregado_de")
    .eq("id", id)
    .single();
  if (e1?.message.includes("agregado_de")) return error("Falta correr el SQL de agregados en Supabase");
  if (!p) return error("Presupuesto no encontrado");
  // Un agregado de un agregado se cuelga del original.
  const { data: original } = p.agregado_de
    ? await supabase.from("presupuestos").select("id, codigo, titulo, cliente_id, marca, area_id, responsable, estado").eq("id", p.agregado_de).single()
    : { data: p };
  if (!original) return error("No se encontró el presupuesto original");
  if (!p.agregado_de && original.estado !== "enviado" && !estaCongelado(original.estado)) {
    return error("Los agregados son para presupuestos enviados o aprobados");
  }
  if (!original.codigo) return error("El presupuesto no tiene ID");
  const { data: existentes } = await supabase.from("presupuestos").select("codigo").like("codigo", `${original.codigo}-A%`);
  const codigo = codigoAgregado(original.codigo, (existentes ?? []).map((x) => x.codigo as string | null));
  const { data: nuevo, error: e } = await supabase
    .from("presupuestos")
    .insert({
      codigo,
      agregado_de: original.id,
      cliente_id: original.cliente_id,
      marca: original.marca,
      titulo: `${original.titulo} · agregado`,
      area_id: original.area_id,
      responsable: original.responsable,
      fecha_elaboracion: hoy(),
      estado: "borrador",
    })
    .select("id")
    .single();
  if (e) return error(e.message);
  revalidatePath("/presupuestos");
  revalidatePath(`/presupuestos/${original.id}`);
  return { ok: true, mensaje: `Agregado ${codigo} creado: cargá lo que pidió el cliente`, id: nuevo.id as string };
}

/**
 * Suma a la fila de Facturación del original (la última sin FC N°) las filas de sus agregados aprobados que todavía
 * no tienen FC. Se llama al aprobar un original o un agregado. Si el original ya está facturado, el agregado queda
 * en su propia fila. Antes de correr el SQL de agregados no hace nada.
 */
async function vincularAgregados(supabase: Awaited<ReturnType<typeof db>>, id: string) {
  const { data: yo, error: e } = await supabase.from("presupuestos").select("id, agregado_de").eq("id", id).single();
  if (e || !yo) return;
  const originalId = (yo.agregado_de as string | null) ?? yo.id;
  const [{ data: original }, { data: agregados }, { data: filasOriginal }] = await Promise.all([
    supabase.from("presupuestos").select("estado").eq("id", originalId).single(),
    supabase.from("presupuestos").select("id, estado").eq("agregado_de", originalId).is("eliminado_at", null),
    supabase.from("presupuesto_facturas").select("id, fc_numero, sumada_a, periodo, oc_numero").eq("presupuesto_id", originalId).order("orden"),
  ]);
  if (!original || !estaCongelado(original.estado)) return;
  const destino = [...(filasOriginal ?? [])].reverse().find((f) => !f.fc_numero?.trim() && !f.sumada_a);
  if (!destino) return;
  const aprobados = (agregados ?? []).filter((a) => estaCongelado(a.estado)).map((a) => a.id as string);
  if (!aprobados.length) return;
  const { data: filas } = await supabase.from("presupuesto_facturas").select("id, fc_numero, sumada_a").in("presupuesto_id", aprobados);
  const libres = (filas ?? []).filter((f) => !f.fc_numero?.trim() && !f.sumada_a).map((f) => f.id as string);
  if (libres.length) {
    await supabase.from("presupuesto_facturas").update({ sumada_a: destino.id, periodo: destino.periodo, oc_numero: destino.oc_numero }).in("id", libres);
  }
}

/** Lo que se carga en la fila del original (período, OC, FC, envío y cobro) pasa también a sus agregados sumados. */
async function propagarASumadas(supabase: Awaited<ReturnType<typeof db>>, filaId: string) {
  const [{ data: f }, { data: sumadas, error: e }] = await Promise.all([
    supabase.from("presupuesto_facturas").select("periodo, oc_numero, fc_numero, fc_enviada, pagada, fecha_fc, fecha_cobro").eq("id", filaId).single(),
    supabase.from("presupuesto_facturas").select("id, presupuesto_id, presupuestos!inner(estado)").eq("sumada_a", filaId),
  ]);
  if (e || !f || !sumadas?.length) return;
  const vigentes = sumadas.filter((x) => estaCongelado((x.presupuestos as unknown as { estado: Estado }).estado));
  if (!vigentes.length) return;
  const u = await supabase.from("presupuesto_facturas").update(f).in("id", vigentes.map((x) => x.id));
  if (u.error) return;
  for (const pid of new Set(vigentes.map((x) => x.presupuesto_id as string))) await sincronizarFacturado(supabase, pid);
}

/* ======================= Facturación ======================= */

/**
 * Ejecución automática: si todas las filas de facturación del presupuesto tienen FC N°, pasa a "Facturado";
 * si estaba en "Facturado" y ya no, vuelve a "Finalizado".
 */
async function sincronizarFacturado(supabase: Awaited<ReturnType<typeof db>>, presupuestoId: string) {
  const [{ data: p }, { data: filas }] = await Promise.all([
    supabase.from("presupuestos").select("estado").eq("id", presupuestoId).single(),
    supabase.from("presupuesto_facturas").select("fc_numero").eq("presupuesto_id", presupuestoId),
  ]);
  if (!p || !estaCongelado(p.estado) || !filas?.length) return;
  const todas = filas.every((f) => !!f.fc_numero?.trim());
  const nuevo = todas && p.estado !== "facturado" ? "facturado" : !todas && p.estado === "facturado" ? "finalizado" : null;
  if (!nuevo) return;
  const { error: e } = await supabase.from("presupuestos").update({ estado: nuevo }).eq("id", presupuestoId);
  if (e) console.error("No se pudo actualizar la ejecución a", nuevo, e.message);
  revalidatePath(`/presupuestos/${presupuestoId}`);
  revalidatePath("/panel");
}

/**
 * ¿Esa FC ya está cargada en otra fila de Facturación? No cuentan las filas sumadas a esta (agregados) ni a la que
 * esta está sumada: comparten la factura a propósito.
 */
async function fcRepetida(supabase: Awaited<ReturnType<typeof db>>, filaId: string, fc: string | null | undefined): Promise<string | null> {
  const clave = claveComprobante(fc ?? "");
  if (!/\d/.test(clave)) return null;
  const { data } = await supabase
    .from("presupuesto_facturas")
    .select("id, fc_numero, sumada_a, presupuestos(codigo, titulo, eliminado_at)")
    .not("fc_numero", "is", null)
    .neq("fc_numero", "");
  const filas = (data ?? []) as { id: string; fc_numero: string; sumada_a: string | null; presupuestos: unknown }[];
  const { data: yo } = await supabase.from("presupuesto_facturas").select("sumada_a").eq("id", filaId).maybeSingle();
  const madre = (yo?.sumada_a as string | null) ?? null;
  const otra = filas.find(
    (f) => f.id !== filaId && f.sumada_a !== filaId && f.id !== madre && !(madre && f.sumada_a === madre) && claveComprobante(f.fc_numero) === clave,
  );
  if (!otra) return null;
  const p = otra.presupuestos as { codigo: string | null; titulo: string; eliminado_at: string | null } | null;
  return `La FC ${fc} ya está cargada en ${p ? `${p.codigo ?? ""} · ${p.titulo}${p.eliminado_at ? " (en la Papelera)" : ""}` : "otro presupuesto"}. Revisá el número.`;
}

const facturaSchema = z.object({
  importe_neto: num.min(0, "El importe no puede ser negativo"),
  periodo: z.preprocess((v) => (v === "" || v == null ? null : v), z.string().regex(/^\d{4}-\d{2}$/).nullable()),
  oc_numero: textoOpc,
  fc_numero: textoOpc,
  fc_enviada: z.boolean(),
  pagada: z.boolean(),
  comentarios: textoOpc,
});
export type FacturaInput = z.infer<typeof facturaSchema>;

/** Guarda una fila de Facturación (se llama al salir de cada campo). */
export async function guardarFacturaPresupuesto(id: string, datos: FacturaInput): Promise<Resultado> {
  const parsed = facturaSchema.safeParse(datos);
  if (!parsed.success) return error(parsed.error.issues[0]?.message ?? "Revisá los datos");
  const { periodo, ...resto } = parsed.data;
  const supabase = await db();
  // Fechas que se completan solas: la de la FC al cargar el número y la de cobro al marcarla pagada.
  const { data: antes } = await supabase.from("presupuesto_facturas").select("fc_numero, fecha_fc, pagada, fecha_cobro").eq("id", id).single();
  if (resto.fc_numero && claveComprobante(resto.fc_numero) !== claveComprobante(antes?.fc_numero ?? "")) {
    const rep = await fcRepetida(supabase, id, resto.fc_numero);
    if (rep) return error(rep);
  }
  const fechas: { fecha_fc?: string | null; fecha_cobro?: string | null } = {};
  if (resto.fc_numero && !antes?.fecha_fc) fechas.fecha_fc = hoy();
  if (!resto.fc_numero) fechas.fecha_fc = null;
  if (resto.pagada && !antes?.fecha_cobro) fechas.fecha_cobro = hoy();
  if (!resto.pagada) fechas.fecha_cobro = null;
  const { data, error: e } = await supabase
    .from("presupuesto_facturas")
    .update({ ...resto, ...fechas, periodo: periodo ? `${periodo}-01` : null })
    .eq("id", id)
    .select("presupuesto_id")
    .single();
  if (e) return error(e.message);
  await sincronizarFacturado(supabase, data.presupuesto_id);
  await propagarASumadas(supabase, id);
  revalidatePath("/facturacion");
  revalidatePath("/presupuestos");
  revalidatePath("/pendientes");
  return { ok: true, mensaje: "Guardado" };
}

/** Registra que hoy se le pidió la OC al cliente (en una o varias filas de Facturación que todavía no la tienen). */
export async function registrarPedidoOC(ids: string[]): Promise<Resultado> {
  if (!ids.length || !ids.every((x) => z.string().uuid().safeParse(x).success)) return error("Datos inválidos");
  const supabase = await db();
  const { data: filas, error: e } = await supabase.from("presupuesto_facturas").select("id, oc_numero, oc_pedidos").in("id", ids);
  if (e) return error(e.message);
  const dia = hoy();
  let n = 0;
  for (const f of filas ?? []) {
    if (f.oc_numero?.trim()) continue;
    const pedidos = (f.oc_pedidos as string[] | null) ?? [];
    if (pedidos.includes(dia)) continue; // una vez por día alcanza
    const u = await supabase.from("presupuesto_facturas").update({ oc_pedidos: [...pedidos, dia] }).eq("id", f.id);
    if (u.error) return error(u.error.message);
    n++;
  }
  revalidatePath("/facturacion");
  revalidatePath("/pendientes");
  return { ok: true, mensaje: n ? `Pedido de OC registrado (${n} ${n === 1 ? "presupuesto" : "presupuestos"})` : "Ya estaba registrado hoy" };
}

/** Marca que la FC ya se le mandó al cliente. */
export async function marcarFcEnviada(id: string): Promise<Resultado> {
  const supabase = await db();
  const { error: e } = await supabase.from("presupuesto_facturas").update({ fc_enviada: true }).eq("id", id);
  if (e) return error(e.message);
  await propagarASumadas(supabase, id);
  revalidatePath("/facturacion");
  revalidatePath("/pendientes");
  return { ok: true, mensaje: "FC marcada como enviada" };
}

/** Marca una factura como cobrada en una fecha (por defecto, hoy). */
export async function marcarCobrada(id: string, fecha: string): Promise<Resultado> {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(fecha)) return error("Fecha inválida");
  const supabase = await db();
  const { error: e } = await supabase.from("presupuesto_facturas").update({ pagada: true, fecha_cobro: fecha }).eq("id", id);
  if (e) return error(e.message);
  await propagarASumadas(supabase, id);
  revalidatePath("/facturacion");
  revalidatePath("/pendientes");
  revalidatePath("/panel");
  return { ok: true, mensaje: "Marcada como cobrada" };
}

/* ---------- Cruce con las facturas de venta de Sigma ---------- */

const diasAtras = (n: number) => {
  const d = new Date(`${hoy()}T12:00:00Z`);
  d.setUTCDate(d.getUTCDate() - n);
  return d.toISOString().slice(0, 10);
};

/**
 * Lee las facturas de la agencia en Sigma (último año): sugiere la FC de las filas que todavía no la tienen y
 * marca cobradas las que en Sigma figuran pagadas (con la fecha del recibo). Si Sigma no responde, no pasa nada.
 */
export type CruceSigmaVentas = {
  sugerencias: Record<string, Sugerencia[]>;
  /** FC de Sigma que no están en ninguna fila («Buscar en Sigma»). */
  libres: LibreSigma[];
  /** Cliente de Sigma de cada fila (id de fila → código de 6 dígitos). */
  /** Razones sociales de Sigma del cliente de cada fila (un cliente de la agencia puede agrupar varias) y su nombre. */
  clienteDeFila: Record<string, { ids: string[]; nombre: string } | null>;
  /** Nombre en la app de cada cliente de Sigma (código de 6 dígitos → nombre). */
  nombreCliente: Record<string, string>;
  cobradas: number;
  /** Filas a las que se les puso la FC sola porque la OC figura en la observación de la factura de Sigma. */
  asociadas: number;
  error?: string;
};

// Nombre de cada artículo de Sigma (ej. BTL1 → ACTIVACIONES): cambian poco, se guardan mientras dure el servidor.
const articulosSigma = new Map<string, string>();
async function nombresArticulos(facturas: FacturaVentaSigma[]): Promise<Map<string, string>> {
  const faltan = [...new Set(facturas.flatMap((f) => (f.items ?? []).map((i) => i.articuloId.trim())))].filter((id) => id && !articulosSigma.has(id));
  // De a uno: Sigma rechaza (429) más de 5 consultas a la vez.
  for (const id of faltan.slice(0, 40)) {
    try {
      const a = await sigmaRequest<{ id: string; descripcion: string }[]>("ExportArticulos", { query: { id } });
      articulosSigma.set(id, a?.[0]?.descripcion?.trim() || id);
    } catch {
      /* sin nombre: se muestra el código */
    }
  }
  return articulosSigma;
}

/**
 * Lo que factura cada FC de Sigma de los últimos 4 meses (artículos y observación), para «Buscar en Sigma». Va
 * aparte porque con el detalle Sigma tarda bastante más: se pide al abrir el buscador y se guarda 10 minutos.
 */
let detallesCache: { cuando: number; datos: Record<number, string> } | null = null;
export async function detallesSigmaVentas(): Promise<Record<number, string>> {
  await db(); // solo usuarios que entraron
  if (detallesCache && Date.now() - detallesCache.cuando < 10 * 60_000) return detallesCache.datos;
  try {
    const facturas = (await sigmaRequest<FacturaVentaSigma[]>("ExportFacturas", { query: { dde: diasAtras(120), hta: hoy(), empresa: "0001", items: "S" } })) ?? [];
    const articulos = await nombresArticulos(facturas);
    const datos = Object.fromEntries(facturas.map((f) => [f.id, detalleFactura(f, articulos)]).filter(([, d]) => d));
    detallesCache = { cuando: Date.now(), datos };
    return datos;
  } catch {
    return detallesCache?.datos ?? {};
  }
}

// Las facturas de venta de Sigma se comparten 30 segundos entre todos los que abren Facturación: Sigma rechaza (429)
// dos consultas iguales casi al mismo tiempo, y así la segunda persona no se queda sin «Buscar en Sigma».
let facturasCache: { cuando: number; promesa: Promise<FacturaVentaSigma[]> } | null = null;
function facturasVentaSigma(): Promise<FacturaVentaSigma[]> {
  if (!facturasCache || Date.now() - facturasCache.cuando > 30_000) {
    const promesa = sigmaRequest<FacturaVentaSigma[]>("ExportFacturas", { query: { dde: diasAtras(400), hta: hoy(), empresa: "0001" } }).then((r) => r ?? []);
    facturasCache = { cuando: Date.now(), promesa };
    promesa.catch(() => (facturasCache = null)); // si falló, el próximo vuelve a pedir
  }
  return facturasCache.promesa;
}

export async function cruzarSigmaVentas(): Promise<CruceSigmaVentas> {
  const supabase = await db();
  const vacio: CruceSigmaVentas = { sugerencias: {}, libres: [], clienteDeFila: {}, nombreCliente: {}, cobradas: 0, asociadas: 0 };
  const [{ data, error: e }, { data: clientes }] = await Promise.all([
    supabase.from("presupuesto_facturas").select("id, presupuesto_id, importe_neto, oc_numero, fc_numero, pagada, presupuestos!inner(estado, eliminado_at, clientes(id, nombre, sigma_cliente_id))"),
    supabase.from("clientes").select("nombre, sigma_cliente_id, grupo_id").not("sigma_cliente_id", "is", null),
  ]);
  if (e) return { ...vacio, error: e.message };
  const seis = (c: string | null | undefined) => (c?.trim() ? c.trim().padStart(6, "0") : null);
  const nombreCliente = Object.fromEntries((clientes ?? []).map((c) => [seis(c.sigma_cliente_id as string)!, c.nombre as string]));
  // Razones sociales de cada cliente de la agencia: la suya (si tiene) y las que tienen a ese cliente como grupo.
  const razones = new Map<string, string[]>();
  for (const c of clientes ?? []) {
    const g = c.grupo_id as string | null;
    if (g) razones.set(g, [...(razones.get(g) ?? []), seis(c.sigma_cliente_id as string)!]);
  }
  type P = { estado: Estado; eliminado_at: string | null; clientes: { id: string; nombre: string; sigma_cliente_id: string | null } | null };
  const idsDe = (c: P["clientes"]) => (c ? [...new Set([...(c.sigma_cliente_id ? [seis(c.sigma_cliente_id)!] : []), ...(razones.get(c.id) ?? [])])] : []);
  const filas: FilaCruce[] = (data ?? [])
    .filter((f) => {
      const p = f.presupuestos as unknown as P;
      return !p.eliminado_at && estaCongelado(p.estado);
    })
    .map((f) => ({
      id: f.id as string,
      clienteSigma: idsDe((f.presupuestos as unknown as P).clientes),
      importe: Number(f.importe_neto),
      fc: (f.fc_numero as string | null) ?? null,
      pagada: !!f.pagada,
      oc: (f.oc_numero as string | null) ?? null,
    }));
  const presupuestoDe = new Map((data ?? []).map((f) => [f.id as string, f.presupuesto_id as string]));
  const clienteDeFila = Object.fromEntries(
    (data ?? []).map((f) => {
      const c = (f.presupuestos as unknown as P).clientes;
      const ids = idsDe(c);
      return [f.id as string, ids.length ? { ids, nombre: c!.nombre } : null];
    }),
  );
  if (!filas.some((f) => !f.pagada)) return { ...vacio, clienteDeFila, nombreCliente };
  let facturas: FacturaVentaSigma[];
  try {
    facturas = await facturasVentaSigma();
  } catch (err) {
    return { ...vacio, clienteDeFila, nombreCliente, error: (err as Error).message };
  }
  // La OC escrita en la observación de la factura de Sigma: si hay una sola, la FC se pone sola.
  let asociadas = 0;
  const tocados = new Set<string>();
  for (const a of asociarPorOc(filas, facturas)) {
    const u = await supabase.from("presupuesto_facturas").update({ fc_numero: a.fc, fecha_fc: a.fecha }).eq("id", a.id).or("fc_numero.is.null,fc_numero.eq.").select("id");
    if (u.error || !u.data?.length) continue;
    const fila = filas.find((x) => x.id === a.id);
    if (fila) fila.fc = a.fc;
    await propagarASumadas(supabase, a.id);
    const pid = presupuestoDe.get(a.id);
    if (pid) tocados.add(pid);
    asociadas++;
  }
  for (const pid of tocados) await sincronizarFacturado(supabase, pid);
  if (asociadas) {
    revalidatePath("/facturacion");
    revalidatePath("/presupuestos");
    revalidatePath("/pendientes");
  }
  const sugerencias = sugerirFc(filas, facturas);
  const libres = libresSigma(filas, facturas);

  // Cobranzas: la fecha sale del recibo de Sigma.
  const posibles = cobradasEnSigma(filas, facturas, new Map());
  let cobradas = 0;
  if (posibles.length) {
    const fechas = new Map<number, string>();
    try {
      type Recibo = { fecha: string; facturas: { id: number }[] };
      const recibos = (await sigmaRequest<Recibo[]>("ExportRecibosDetalle", { query: { dde: diasAtras(400), hta: hoy(), empresa: "0001" } })) ?? [];
      for (const r of recibos) for (const f of r.facturas ?? []) if (!fechas.has(f.id) || fechas.get(f.id)! < r.fecha) fechas.set(f.id, r.fecha);
    } catch {
      /* sin recibos: se usa la fecha de hoy */
    }
    for (const c of cobradasEnSigma(filas, facturas, fechas)) {
      const u = await supabase.from("presupuesto_facturas").update({ pagada: true, fecha_cobro: c.fecha ?? hoy() }).eq("id", c.id).eq("pagada", false);
      if (u.error) continue;
      await propagarASumadas(supabase, c.id);
      cobradas++;
    }
    if (cobradas) {
      revalidatePath("/facturacion");
      revalidatePath("/pendientes");
      revalidatePath("/panel");
    }
  }
  return { sugerencias, libres, clienteDeFila, nombreCliente, cobradas, asociadas };
}

/**
 * Compras: las facturas cargadas desde la app que en Sigma ya no tienen saldo → sus cuotas quedan pagadas, con la
 * fecha del último pago a ese proveedor en Sigma (o hoy si no se encuentra).
 */
export async function cruzarSigmaCompras(): Promise<{ pagadas: number; error?: string }> {
  const supabase = await db();
  const { data, error: e } = await supabase
    .from("facturas_compra")
    .select("id, empresa, proveedor_sigma, numero, fecha, facturas_compra_cuotas(id, pagada)")
    .eq("sigma_estado", "enviada");
  if (e) return { pagadas: 0, error: e.message };
  type Cuota = { id: string; pagada: boolean };
  const app = (data ?? []).map((f) => ({
    id: f.id as string,
    empresa: f.empresa as string,
    proveedorSigma: (f.proveedor_sigma as string | null) ?? null,
    numero: f.numero as string,
    fecha: f.fecha as string,
    cuotasSinPagar: ((f.facturas_compra_cuotas as Cuota[]) ?? []).filter((q) => !q.pagada).map((q) => q.id),
  }));
  const conDeuda = app.filter((f) => f.cuotasSinPagar.length && f.proveedorSigma);
  if (!conDeuda.length) return { pagadas: 0 };
  const desde = conDeuda.map((f) => f.fecha).sort()[0];
  let enSigma: FacturaCompraPendiente[];
  let pagos: { cuentaProveedor: string; fecha: string }[] = [];
  try {
    [enSigma, pagos] = await Promise.all([
      sigmaRequest<FacturaCompraPendiente[]>("ExportFacturasCompra", { query: { dde: desde, hta: hoy(), empresa: "0001,0003" } }).then((x) => x ?? []),
      sigmaRequest<{ cuentaProveedor: string; fecha: string }[]>("ExportRecibosPagos", { query: { dde: desde, hta: hoy(), empresa: "0001,0003" } })
        .then((x) => x ?? [])
        .catch(() => []),
    ]);
  } catch (err) {
    return { pagadas: 0, error: (err as Error).message };
  }
  const ids = new Set(comprasPagadasEnSigma(conDeuda, enSigma));
  let pagadas = 0;
  for (const f of conDeuda.filter((x) => ids.has(x.id))) {
    const p5 = f.proveedorSigma!.trim().padStart(5, "0");
    const fechaPago =
      pagos
        .filter((p) => p.cuentaProveedor?.trim().padStart(5, "0") === p5 && p.fecha >= f.fecha)
        .map((p) => p.fecha)
        .sort()
        .at(-1) ?? hoy();
    const u = await supabase.from("facturas_compra_cuotas").update({ pagada: true, fecha_pago: fechaPago }).in("id", f.cuotasSinPagar);
    if (!u.error) pagadas++;
  }
  if (pagadas) {
    revalidatePath("/compras");
    revalidatePath("/pendientes");
  }
  return { pagadas };
}

/** Estado de cuenta: marca (o desmarca) un proveedor de Sigma como «no es de la agencia». */
export async function marcarFueraAgencia(sigmaId: string, fuera: boolean): Promise<Resultado> {
  if (!/^\d{1,10}$/.test(sigmaId.trim())) return error("Proveedor inválido");
  const supabase = await db();
  const id = sigmaId.trim().padStart(5, "0");
  const { data, error: e } = await supabase.from("proveedores").update({ fuera_agencia: fuera }).in("sigma_id", [id, String(Number(id))]).select("id");
  if (e) return error(/fuera_agencia/.test(e.message) ? "Falta correr el SQL de Cuentas en Supabase." : e.message);
  if (!data?.length) return error("Ese proveedor no está en el Catálogo: traé los proveedores de Sigma desde Configuración.");
  revalidatePath("/cuentas");
  return { ok: true, mensaje: fuera ? "Oculto" : "Visible" };
}

/** Anota en la fila la FC que se encontró en Sigma. */
export async function usarFcSigma(id: string, fc: string, fecha: string): Promise<Resultado> {
  if (!z.string().uuid().safeParse(id).success || !fc.trim() || !/^\d{4}-\d{2}-\d{2}$/.test(fecha)) return error("Datos inválidos");
  const supabase = await db();
  const rep = await fcRepetida(supabase, id, fc);
  if (rep) return error(rep);
  const { data, error: e } = await supabase
    .from("presupuesto_facturas")
    .update({ fc_numero: fc.trim(), fecha_fc: fecha })
    .eq("id", id)
    .or("fc_numero.is.null,fc_numero.eq.")
    .select("presupuesto_id")
    .maybeSingle();
  if (e) return error(e.message);
  if (!data) return error("Esa fila ya tiene FC. Recargá la página.");
  await sincronizarFacturado(supabase, data.presupuesto_id);
  await propagarASumadas(supabase, id);
  revalidatePath("/facturacion");
  revalidatePath("/presupuestos");
  revalidatePath("/pendientes");
  return { ok: true, mensaje: `FC ${fc} anotada` };
}

/** Divide una fila en dos (OC en partes): la nueva arranca con la mitad del importe de la original. */
export async function dividirFacturaPresupuesto(id: string): Promise<Resultado> {
  const supabase = await db();
  const { data: f } = await supabase.from("presupuesto_facturas").select("presupuesto_id, importe_neto, orden").eq("id", id).single();
  if (!f) return error("Fila no encontrada");
  const total = Number(f.importe_neto);
  const mitad = Math.round((total / 2) * 100) / 100;
  const u = await supabase.from("presupuesto_facturas").update({ importe_neto: total - mitad }).eq("id", id);
  if (u.error) return error(u.error.message);
  const ins = await supabase.from("presupuesto_facturas").insert({ presupuesto_id: f.presupuesto_id, importe_neto: mitad, orden: (f.orden ?? 0) + 1 });
  if (ins.error) return error(ins.error.message);
  await sincronizarFacturado(supabase, f.presupuesto_id);
  revalidatePath("/facturacion");
  revalidatePath("/presupuestos");
  return { ok: true, mensaje: "Dividido en dos partes: ajustá los importes" };
}

/** Quita una parte; su importe se suma a otra parte del mismo presupuesto (siempre queda al menos una). */
export async function quitarParteFacturaPresupuesto(id: string): Promise<Resultado> {
  const supabase = await db();
  const { data: f } = await supabase.from("presupuesto_facturas").select("presupuesto_id, importe_neto, fc_numero").eq("id", id).single();
  if (!f) return error("Fila no encontrada");
  if (f.fc_numero) return error("Esta parte ya tiene FC N°: borralo primero si querés quitarla");
  const { data: otras } = await supabase
    .from("presupuesto_facturas")
    .select("id, importe_neto")
    .eq("presupuesto_id", f.presupuesto_id)
    .neq("id", id)
    .order("orden");
  if (!otras?.length) return error("Es la única fila del presupuesto");
  const destino = otras[0];
  const u = await supabase.from("presupuesto_facturas").update({ importe_neto: Number(destino.importe_neto) + Number(f.importe_neto) }).eq("id", destino.id);
  if (u.error) return error(u.error.message);
  const d = await supabase.from("presupuesto_facturas").delete().eq("id", id);
  if (d.error) return error(d.error.message);
  await sincronizarFacturado(supabase, f.presupuesto_id);
  revalidatePath("/facturacion");
  revalidatePath("/presupuestos");
  return { ok: true, mensaje: "Parte quitada" };
}

/* ======================= Costos reales ======================= */

const realSchema = z.object({
  id: z.string().uuid(),
  presupuestada: z.boolean(),
  // Solo para gastos no presupuestados:
  rubro_id: uuidOpc.optional(),
  concepto: z.string().trim().min(1, "Cada gasto necesita un concepto"),
  proveedor: textoOpc.optional(),
  real_igual: z.boolean(),
  real_precio: numOpc,
  real_cantidad: numOpc,
  real_horas: numOpc,
  real_dias: numOpc,
  real_monto: numOpc,
  real_fuente: z.enum(["sigma", "manual", "caja_chica", "connecteam"]).nullable(),
  real_comprobante: textoOpc,
  real_fecha: textoOpc,
  real_observaciones: textoOpc,
});
export type RealInput = z.infer<typeof realSchema>;

export async function guardarCostosReales(presupuestoId: string, filas: RealInput[]): Promise<Resultado> {
  const parsed = z.array(realSchema).safeParse(filas);
  if (!parsed.success) return error(parsed.error.issues[0]?.message ?? "Datos inválidos");
  const negativos = parsed.data.some((f) => [f.real_precio, f.real_cantidad, f.real_horas, f.real_dias, f.real_monto].some((v) => v != null && v < 0));
  if (negativos) return error("Los valores reales no pueden ser negativos");
  const supabase = await db();

  // Gastos no presupuestados que se quitaron.
  const extras = parsed.data.filter((f) => !f.presupuestada).map((f) => f.id);
  let borrar = supabase.from("presupuesto_lineas").delete().eq("presupuesto_id", presupuestoId).eq("presupuestada", false);
  if (extras.length) borrar = borrar.not("id", "in", `(${extras.join(",")})`);
  const del = await borrar;
  if (del.error) return error(del.error.message);

  for (const f of parsed.data) {
    const real = {
      real_igual: f.real_igual,
      real_precio: f.real_precio,
      real_cantidad: f.real_cantidad,
      real_horas: f.real_horas,
      real_dias: f.real_dias,
      real_monto: f.real_monto,
      real_fuente: f.real_fuente,
      real_comprobante: f.real_comprobante,
      real_fecha: f.real_fecha,
      real_observaciones: f.real_observaciones,
    };
    const r = f.presupuestada
      ? await supabase.from("presupuesto_lineas").update(real).eq("id", f.id).eq("presupuesto_id", presupuestoId)
      : await supabase.from("presupuesto_lineas").upsert({
          id: f.id,
          presupuesto_id: presupuestoId,
          presupuestada: false,
          rubro_id: f.rubro_id ?? null,
          concepto: f.concepto,
          proveedor: f.proveedor ?? null,
          orden: 10000,
          ...real,
        });
    if (r.error) return error(r.error.message);
  }
  revalidatePath(`/presupuestos/${presupuestoId}/costos`);
  revalidatePath("/presupuestos");
  return { ok: true, mensaje: "Costos reales guardados" };
}

export async function registrarFactura(_: Resultado, form: FormData): Promise<Resultado> {
  const parsed = z
    .object({
      presupuesto_id: z.string().uuid(),
      fecha: z.string().regex(/^\d{4}-\d{2}-\d{2}$/),
      numero: z.string().trim().min(1),
      monto_neto: num.positive(),
      observaciones: textoOpc,
    })
    .safeParse(Object.fromEntries(form));
  if (!parsed.success) return error("Completá fecha, número y monto neto (mayor que 0)");
  const supabase = await db();
  const { error: e } = await supabase.from("facturacion").insert(parsed.data);
  if (e) return error(e.message);
  revalidatePath(`/presupuestos/${parsed.data.presupuesto_id}/costos`);
  return { ok: true, mensaje: "Factura registrada" };
}

export async function eliminarFactura(_: Resultado, form: FormData): Promise<Resultado> {
  const id = String(form.get("id") ?? "");
  const presupuestoId = String(form.get("presupuesto_id") ?? "");
  const supabase = await db();
  const { error: e } = await supabase.from("facturacion").delete().eq("id", id);
  if (e) return error(e.message);
  revalidatePath(`/presupuestos/${presupuestoId}/costos`);
  return { ok: true, mensaje: "Factura eliminada" };
}

/* ======================= Catálogo y configuración ======================= */

/** Para buscar un nombre exacto sin importar mayúsculas (ilike sin comodines). */
const nombreExacto = (n: string) => n.replace(/[\\%_]/g, (c) => `\\${c}`);

/**
 * ¿Hay otro concepto que se llame igual o casi igual (tildes, plurales, signos) en cualquier rubro del Catálogo?
 * Si se edita uno y no se le cambia el nombre, no se controla (así se pueden corregir los que ya estaban repetidos).
 */
async function conceptoRepetido(supabase: Awaited<ReturnType<typeof db>>, _rubroId: string, nombre: string, id?: string) {
  const { data } = await supabase.from("conceptos").select("id, nombre, activo, rubros(nombre)");
  const lista = (data ?? []) as { id: string; nombre: string; activo: boolean; rubros: unknown }[];
  const clave = claveConcepto(nombre);
  const propio = id ? lista.find((c) => c.id === id) : null;
  if (propio && claveConcepto(propio.nombre) === clave) return null;
  const otro = repetido(lista, clave, (c) => claveConcepto(c.nombre), id);
  if (!otro) return null;
  const rubro = (otro.rubros as { nombre: string } | null)?.nombre ?? "otro rubro";
  return `Ya existe «${otro.nombre}» en el rubro ${rubro}${otro.activo ? "" : " (está inactivo: activalo)"}. Usá ese en vez de crear otro.`;
}

/** ¿Hay otro rubro con ese nombre en la misma área (o entre los comunes)? Devuelve el mensaje para mostrar. */
async function rubroRepetido(supabase: Awaited<ReturnType<typeof db>>, areaId: string | null, nombre: string, id?: string) {
  let q = supabase.from("rubros").select("id, activo, areas(nombre)").ilike("nombre", nombreExacto(nombre));
  q = areaId ? q.eq("area_id", areaId) : q.is("area_id", null);
  if (id) q = q.neq("id", id);
  const { data } = await q.limit(1);
  const otro = data?.[0];
  if (!otro) return null;
  const area = (otro.areas as unknown as { nombre: string } | null)?.nombre;
  return `Ya existe el rubro "${nombre}" ${area ? `en el área ${area}` : "entre los comunes"}${otro.activo ? "" : " (está inactivo: activalo en Configuración en vez de crearlo)"}`;
}

async function guardarFila(tabla: string, id: string | undefined, fila: Record<string, unknown>, ruta: string, mensaje: string): Promise<Resultado> {
  const supabase = await db();
  const { error: e } = id ? await supabase.from(tabla).update(fila).eq("id", id) : await supabase.from(tabla).insert(fila);
  if (e) return error(e.code === "23505" ? "Ya existe uno con ese nombre" : e.message);
  revalidatePath(ruta);
  return { ok: true, mensaje };
}

export async function guardarConcepto(_: Resultado, form: FormData): Promise<Resultado> {
  const parsed = z
    .object({
      id: z.string().uuid().optional(),
      rubro_id: z.string().uuid(),
      nombre: z.string().trim().min(1),
      unidad: textoOpc,
      origen: z.enum(["propio", "proveedor", "personal"]),
      tarifa: numOpc,
      proveedor_id: uuidOpc,
      markup: numOpc,
      texto_cliente: textoOpc.optional(),
    })
    .safeParse(Object.fromEntries(form));
  if (!parsed.success) return error("Revisá rubro, nombre y números");
  const { id, ...fila } = parsed.data;
  if (fila.markup != null && fila.markup <= 0) return error("El markup es un multiplicador (ej. 1.4)");
  const ocultas = z.array(z.string().uuid()).safeParse(form.getAll("areas_ocultas"));
  if (!ocultas.success) return error("Revisá las áreas donde se oculta");
  const porDefecto = z.array(z.string().uuid()).safeParse(form.getAll("por_defecto_areas"));
  if (!porDefecto.success) return error("Revisá las áreas por defecto");
  const repetido = await conceptoRepetido(await db(), fila.rubro_id, fila.nombre, id);
  if (repetido) return error(repetido);
  const { texto_cliente, ...resto } = fila;
  const datos = { ...resto, por_defecto_areas: porDefecto.data, areas_ocultas: ocultas.data, activo: activoDe(form) };
  const res = await guardarFila("conceptos", id, { ...datos, texto_cliente: texto_cliente ?? null }, "/catalogo", "Concepto guardado");
  // Si todavía no se corrió el SQL de "Cómo lo ve el cliente", se guarda igual el resto.
  if (!res?.ok && res?.mensaje.includes("texto_cliente")) {
    if (texto_cliente) return error("Falta correr el SQL de “Cómo lo ve el cliente”: dejá ese campo vacío por ahora");
    return guardarFila("conceptos", id, datos, "/catalogo", "Concepto guardado");
  }
  return res;
}

/**
 * Desde un presupuesto: guarda en el Catálogo una línea escrita a mano (nombre, rubro, unidad, proveedor, precio y markup),
 * para que la próxima vez aparezca en el buscador. Devuelve el id del concepto nuevo para vincular la línea.
 */
export async function guardarLineaEnCatalogo(input: {
  rubro_id: string | null;
  nombre: string;
  unidad: string | null;
  origen: string;
  tarifa: number | null;
  proveedor: string | null;
  markup: number | null;
}): Promise<{ ok: boolean; mensaje: string; id?: string }> {
  const parsed = z
    .object({
      rubro_id: z.string().uuid("La línea necesita un rubro"),
      nombre: z.string().trim().min(1, "Escribí el nombre del concepto"),
      unidad: textoOpc,
      origen: z.enum(["propio", "proveedor", "personal"]),
      tarifa: numOpc.refine((v) => v == null || v >= 0, "El precio no puede ser negativo"),
      proveedor: textoOpc,
      markup: numOpc.refine((v) => v == null || v > 0, "El markup tiene que ser mayor que 0"),
    })
    .safeParse(input);
  if (!parsed.success) return error(parsed.error.issues[0]?.message ?? "Datos inválidos");
  const { proveedor, ...fila } = parsed.data;
  const supabase = await db();
  const repetido = await conceptoRepetido(supabase, fila.rubro_id, fila.nombre);
  if (repetido) return error(repetido);
  // El proveedor se vincula si existe con ese nombre; si no, el concepto queda sin proveedor.
  const { data: prov } = proveedor
    ? await supabase.from("proveedores").select("id").ilike("nombre", nombreExacto(proveedor)).limit(1)
    : { data: null };
  const { data, error: e } = await supabase
    .from("conceptos")
    .insert({ ...fila, proveedor_id: prov?.[0]?.id ?? null, activo: true, por_defecto_areas: [], areas_ocultas: [] })
    .select("id")
    .single();
  if (e) return error(e.code === "23505" ? "Ya existe un concepto con ese nombre" : e.message);
  revalidatePath("/catalogo");
  return { ok: true, mensaje: `«${fila.nombre}» quedó guardado en el Catálogo${proveedor && !prov?.length ? " (sin proveedor: no existe uno con ese nombre)" : ""}`, id: data.id };
}

/**
 * Borra un concepto del catálogo. Los presupuestos que lo usaban no cambian: cada línea guarda su propio nombre,
 * precio y markup; solo pierde el vínculo con el concepto (no se ofrece "Actualizar precios" para esa línea).
 */
export async function eliminarConcepto(id: string): Promise<Resultado> {
  if (!z.string().uuid().safeParse(id).success) return error("Concepto inválido");
  const supabase = await db();
  const { error: e } = await supabase.from("conceptos").delete().eq("id", id);
  if (e) return error(e.message);
  revalidatePath("/catalogo");
  return { ok: true, mensaje: "Concepto eliminado" };
}

export async function guardarRubro(_: Resultado, form: FormData): Promise<Resultado> {
  const parsed = z
    .object({
      id: z.string().uuid().optional(),
      nombre: z.string().trim().min(1),
      orden: z.coerce.number().int(),
      area_id: uuidOpc,
      modo: z.enum(MODOS_RUBRO).default("estandar"),
    })
    .safeParse(Object.fromEntries(form));
  if (!parsed.success) return error("Revisá nombre y orden");
  const { id, ...fila } = parsed.data;
  const repetido = await rubroRepetido(await db(), fila.area_id, fila.nombre, id);
  if (repetido) return error(repetido);
  return guardarFila(
    "rubros",
    id,
    {
      ...fila,
      alerta_sin_cotizar: form.get("alerta_sin_cotizar") != null,
      revisar_si_se_usa: form.get("revisar_si_se_usa") != null,
      // por_medida se mantiene por compatibilidad: las líneas que se cotizan con la cotización del proveedor.
      por_medida: fila.modo === "medida" || fila.modo === "unidad",
      activo: activoDe(form),
    },
    "/configuracion",
    "Rubro guardado",
  );
}

export async function guardarProveedor(_: Resultado, form: FormData): Promise<Resultado> {
  const parsed = z.object({ id: z.string().uuid().optional(), nombre: z.string().trim().min(1) }).safeParse(Object.fromEntries(form));
  if (!parsed.success) return error("Completá el nombre");
  const rubros = z.array(z.string().uuid()).safeParse(form.getAll("rubros"));
  if (!rubros.success) return error("Revisá los rubros");
  const { id, ...datos } = parsed.data;
  const fila = { ...datos, activo: activoDe(form) };
  const supabase = await db();
  // Mismo proveedor escrito distinto («PUKA-YANA S.A.» / «Puka Yana SA»): no se deja crear otro.
  const { data: todos } = await supabase.from("proveedores").select("id, nombre");
  const lista = (todos ?? []) as { id: string; nombre: string }[];
  const propio = id ? lista.find((x) => x.id === id) : null;
  if (!propio || claveRazonSocial(propio.nombre) !== claveRazonSocial(datos.nombre)) {
    const otro = repetido(lista, claveRazonSocial(datos.nombre), (x) => claveRazonSocial(x.nombre), id);
    if (otro) return error(`Ya existe el proveedor «${otro.nombre}». Usá ese en vez de crear otro.`);
  }

  let proveedorId = id;
  if (id) {
    const { error: e } = await supabase.from("proveedores").update(fila).eq("id", id);
    if (e) return error(e.code === "23505" ? "Ya existe un proveedor con ese nombre" : e.message);
  } else {
    const { data, error: e } = await supabase.from("proveedores").insert(fila).select("id").single();
    if (e) return error(e.code === "23505" ? "Ya existe un proveedor con ese nombre" : e.message);
    proveedorId = data.id as string;
  }

  // Rubros en los que trabaja: se reemplazan por los tildados.
  const del = await supabase.from("proveedor_rubros").delete().eq("proveedor_id", proveedorId);
  if (del.error) return error(del.error.message);
  if (rubros.data.length) {
    const ins = await supabase.from("proveedor_rubros").insert(rubros.data.map((rubro_id) => ({ proveedor_id: proveedorId, rubro_id })));
    if (ins.error) return error(ins.error.message);
  }
  revalidatePath("/catalogo");
  revalidatePath("/configuracion");
  return { ok: true, mensaje: "Proveedor guardado" };
}

/** Emisora o soporte de un proveedor (sin precios). */
export async function guardarMedioProveedor(_: Resultado, form: FormData): Promise<Resultado> {
  const parsed = z
    .object({
      id: z.string().uuid().optional(),
      proveedor_id: z.string().uuid(),
      clase: z.enum(["emisora", "soporte"]),
      nombre: z.string().trim().min(1),
      tipo: z.string().trim().optional(),
      provincia: z.string().trim().optional(),
      medida: z.string().trim().optional(),
    })
    .safeParse(Object.fromEntries(form));
  if (!parsed.success) {
    return error(form.get("clase") === "soporte" ? "Completá la ubicación del soporte" : "Completá el nombre de la emisora");
  }
  const { id, ...d } = parsed.data;
  const fila = { ...d, tipo: d.tipo || null, provincia: d.provincia || null, medida: d.clase === "soporte" ? d.medida || null : null };
  const res = await guardarFila("proveedor_medios", id, fila, "/catalogo", d.clase === "soporte" ? "Soporte guardado" : "Emisora guardada");
  if (res?.ok) revalidatePath("/presupuestos", "layout");
  return res;
}

export async function quitarMedioProveedor(_: Resultado, form: FormData): Promise<Resultado> {
  const id = z.string().uuid().safeParse(form.get("id"));
  if (!id.success) return error("No se encontró");
  const supabase = await db();
  const { error: e } = await supabase.from("proveedor_medios").delete().eq("id", id.data);
  if (e) return error(e.message);
  revalidatePath("/catalogo");
  revalidatePath("/presupuestos", "layout");
  return { ok: true, mensaje: "Quitado" };
}

export async function guardarResponsable(_: Resultado, form: FormData): Promise<Resultado> {
  const parsed = z.object({ id: z.string().uuid().optional(), nombre: z.string().trim().min(1) }).safeParse(Object.fromEntries(form));
  if (!parsed.success) return error("Completá el nombre");
  const { id, ...fila } = parsed.data;
  return guardarFila("responsables", id, { ...fila, activo: activoDe(form) }, "/configuracion", "Responsable guardado");
}

/** Nombre con el que se muestra un usuario (por ejemplo, en "Elaboró"). */
export async function guardarUsuario(_: Resultado, form: FormData): Promise<Resultado> {
  const parsed = z.object({ id: z.string().uuid(), nombre: textoOpc }).safeParse(Object.fromEntries(form));
  if (!parsed.success) return error("Datos inválidos");
  const { id, nombre } = parsed.data;
  const supabase = await db();
  const { error: e } = await supabase.from("usuarios").update({ nombre }).eq("id", id);
  if (e) return error(e.message);
  revalidatePath("/configuracion");
  return { ok: true, mensaje: "Usuario guardado" };
}

/**
 * Da de alta a una persona para que pueda entrar a la app: se crea su usuario en Supabase (con la clave secreta,
 * solo en el servidor) y queda en Usuarios con su nombre. Entra con su email: en el login pide el link de acceso.
 */
export async function agregarUsuario(_: Resultado, form: FormData): Promise<Resultado> {
  const parsed = z
    .object({ email: z.string().trim().toLowerCase().email("Revisá el email"), nombre: textoOpc })
    .safeParse(Object.fromEntries(form));
  if (!parsed.success) return error(parsed.error.issues[0]?.message ?? "Revisá el email");
  const { email, nombre } = parsed.data;
  const supabase = await db(); // solo alguien que ya entró puede agregar usuarios
  if (!process.env.SUPABASE_SECRET_KEY) {
    return error("Falta configurar SUPABASE_SECRET_KEY en Vercel (Settings → Environment Variables) para poder agregar usuarios.");
  }
  const admin = createAdminClient();
  const { data, error: e } = await admin.auth.admin.createUser({ email, email_confirm: true });
  if (e) {
    const yaExiste = /already|registered|exists/i.test(e.message);
    return error(yaExiste ? `Ya hay un usuario con el email ${email}` : e.message);
  }
  // La fila de Usuarios la crea un trigger; por las dudas se asegura acá, con el nombre.
  const { error: u } = await supabase.from("usuarios").upsert({ id: data.user.id, email, nombre }, { onConflict: "id" });
  if (u) return error(u.message);
  revalidatePath("/configuracion");
  return { ok: true, mensaje: `Listo: ${email} ya puede entrar a la app con su email` };
}

/** Tramo de markup por costo total. "Hasta" vacío = último tramo, sin tope. */
export async function guardarTramo(_: Resultado, form: FormData): Promise<Resultado> {
  const parsed = z
    .object({
      id: z.string().uuid().optional(),
      area_id: z.string().uuid(),
      hasta: numOpc.refine((v) => v == null || v > 0, "El tope tiene que ser mayor que 0"),
      markup: num.positive("El markup es un multiplicador mayor que 0 (ej. 1,6)"),
    })
    .safeParse(Object.fromEntries(form));
  if (!parsed.success) return error(parsed.error.issues[0]?.message ?? "Revisá tope y markup");
  const { id, ...fila } = parsed.data;
  const supabase = await db();
  const { error: e } = id ? await supabase.from("markup_tramos").update(fila).eq("id", id) : await supabase.from("markup_tramos").insert(fila);
  if (e) return error(e.code === "23505" ? "Ya hay un tramo con ese tope (o ya existe el tramo sin tope)" : e.message);
  revalidatePath("/configuracion");
  return { ok: true, mensaje: "Tramo guardado" };
}

export async function eliminarTramo(_: Resultado, form: FormData): Promise<Resultado> {
  const id = z.string().uuid().safeParse(form.get("id"));
  if (!id.success) return error("Tramo inválido");
  const supabase = await db();
  const { error: e } = await supabase.from("markup_tramos").delete().eq("id", id.data);
  if (e) return error(e.message);
  revalidatePath("/configuracion");
  return { ok: true, mensaje: "Tramo eliminado" };
}

export async function guardarArea(_: Resultado, form: FormData): Promise<Resultado> {
  const parsed = z
    .object({
      id: z.string().uuid().optional(),
      nombre: z.string().trim().min(1),
      prefijo: z.string().trim().toUpperCase().regex(/^[A-Z0-9]{1,6}$/, "Prefijo: hasta 6 letras o números"),
      orden: z.coerce.number().int(),
      color: z.string().regex(/^#[0-9a-fA-F]{6}$/, "Elegí un color").optional(),
    })
    .safeParse(Object.fromEntries(form));
  if (!parsed.success) return error(parsed.error.issues[0]?.message ?? "Revisá los datos");
  const { id, ...fila } = parsed.data;
  revalidatePath("/", "layout");
  return guardarFila(
    "areas",
    id,
    // En el alta (sin id) el checkbox arranca tildado.
    // En el alta (sin id) "Lleva fecha de evento" arranca tildado.
    { ...fila, con_evento: form.get("con_evento") != null || !id, activo: activoDe(form) },
    "/configuracion",
    "Área guardada",
  );
}

export async function guardarImpuesto(_: Resultado, form: FormData): Promise<Resultado> {
  const parsed = z
    .object({ id: z.string().uuid().optional(), nombre: z.string().trim().min(1), porcentaje: num.min(0).max(100) })
    .safeParse(Object.fromEntries(form));
  if (!parsed.success) return error("Revisá nombre y porcentaje");
  const { id, ...fila } = parsed.data;
  return guardarFila("impuestos_venta", id, { ...fila, activo: activoDe(form) }, "/configuracion", "Impuesto guardado");
}

export async function guardarParametros(_: Resultado, form: FormData): Promise<Resultado> {
  const parsed = z
    .object({
      markup_default: num.positive(),
      margen_minimo_pct: num.min(0).max(100),
      iva_pct: num.min(0).max(100),
    })
    .safeParse(Object.fromEntries(form));
  if (!parsed.success) return error("Revisá los valores");
  const supabase = await db();
  const { error: e } = await supabase.from("parametros").update({ ...parsed.data, updated_at: new Date().toISOString() }).eq("id", true);
  if (e) return error(e.message);
  revalidatePath("/configuracion");
  return { ok: true, mensaje: "Parámetros guardados" };
}

/* ======================= Clientes ======================= */

export async function guardarCliente(_: Resultado, form: FormData): Promise<Resultado> {
  const parsed = z
    .object({
      id: z.string().uuid().optional(),
      nombre: z.string().trim().min(1),
      codigo: z.string().trim().toUpperCase().regex(/^[A-Z0-9]{1,12}$/, "Código: hasta 12 letras o números, sin espacios"),
      numero_documento: textoOpc,
      email: textoOpc,
    })
    .safeParse(Object.fromEntries(form));
  if (!parsed.success) return error(parsed.error.issues[0]?.message ?? "Revisá los datos");
  const { id, ...fila } = parsed.data;
  // No se deja cargar dos veces el mismo cliente de la agencia (nombre casi igual o mismo CUIT). Se compara solo
  // con los de la agencia (los que tienen código o están en un grupo): los de la distribuidora, que también vienen
  // de Sigma, no cuentan. Si se edita uno sin cambiar nombre ni CUIT, no se controla.
  const { data: todos } = await (await db()).from("clientes").select("id, nombre, numero_documento").or("codigo.not.is.null,grupo_id.not.is.null");
  const lista = (todos ?? []) as { id: string; nombre: string; numero_documento: string | null }[];
  const propio = id ? lista.find((c) => c.id === id) : null;
  if (!propio || claveRazonSocial(propio.nombre) !== claveRazonSocial(fila.nombre)) {
    const otro = repetido(lista, claveRazonSocial(fila.nombre), (c) => claveRazonSocial(c.nombre), id);
    if (otro) return error(`Ya existe el cliente «${otro.nombre}». Usá ese en vez de crear otro.`);
  }
  if (!propio || claveDocumento(propio.numero_documento) !== claveDocumento(fila.numero_documento)) {
    const otro = repetido(lista, claveDocumento(fila.numero_documento), (c) => claveDocumento(c.numero_documento), id);
    if (otro) return error(`El CUIT ${fila.numero_documento} ya es del cliente «${otro.nombre}».`);
  }
  return guardarFila(
    "clientes",
    id,
    { ...fila, tipo_documento: fila.numero_documento ? "CUIT" : null, activo: activoDe(form) },
    "/catalogo",
    "Cliente guardado",
  );
}

export async function guardarMarca(_: Resultado, form: FormData): Promise<Resultado> {
  const parsed = z
    .object({ id: z.string().uuid().optional(), cliente_id: z.string().uuid(), nombre: z.string().trim().min(1, "Completá el nombre de la marca") })
    .safeParse(Object.fromEntries(form));
  if (!parsed.success) return error(parsed.error.issues[0]?.message ?? "Revisá los datos");
  const { id, ...fila } = parsed.data;
  return guardarFila("marcas", id, { ...fila, activo: activoDe(form) }, "/catalogo", "Marca guardada");
}

/** Une una razón social de Sigma con el cliente de la agencia al que pertenece (ej. Gemsa Automotores → ROMAR). */
export async function guardarGrupoCliente(_: Resultado, form: FormData): Promise<Resultado> {
  const parsed = z.object({ id: z.string().uuid(), grupo_id: z.union([z.string().uuid(), z.literal("")]) }).safeParse(Object.fromEntries(form));
  if (!parsed.success) return error("Datos inválidos");
  const { id, grupo_id } = parsed.data;
  if (grupo_id === id) return error("No puede pertenecer a sí mismo");
  const supabase = await db();
  const { error: e } = await supabase.from("clientes").update({ grupo_id: grupo_id || null }).eq("id", id);
  if (e) return error(e.message.includes("grupo_id") ? "Falta correr el SQL de clientes agrupados en Supabase" : e.message);
  revalidatePath("/catalogo");
  return { ok: true, mensaje: grupo_id ? "Unido al cliente de la agencia" : "Quedó como cliente propio" };
}

export async function sincronizarClientes(): Promise<Resultado> {
  const supabase = await db();
  try {
    const n = await sincronizarClientesSigma(supabase);
    revalidatePath("/catalogo");
    return { ok: true, mensaje: `${n} clientes sincronizados desde Sigma` };
  } catch (e) {
    return error((e as Error).message);
  }
}

export async function guardarDatosFiscales(_: Resultado, form: FormData): Promise<Resultado> {
  const parsed = z
    .object({
      id: z.string().uuid(),
      sigma_tipo_iva: z.coerce.number().int().optional(),
      sigma_condicion_venta: z.string().trim().optional(),
    })
    .safeParse(Object.fromEntries(form));
  if (!parsed.success) return error("Datos inválidos");
  const { id, ...fila } = parsed.data;
  const supabase = await db();
  const { error: e } = await supabase.from("clientes").update(fila).eq("id", id);
  if (e) return error(e.message);
  revalidatePath("/catalogo");
  return { ok: true, mensaje: "Guardado" };
}

/* ======================= Facturación en Sigma (opcional) ======================= */

export async function facturarPresupuesto(_: Resultado, form: FormData): Promise<Resultado> {
  const parsed = z
    .object({
      presupuesto_id: z.string().uuid(),
      fecha: z.string().regex(/^\d{4}-\d{2}-\d{2}$/),
      numero_comprobante: z.string().trim().min(1),
      cae_numero: z.string().trim().optional(),
      cae_vencimiento: z.string().trim().optional(),
      observacion: z.string().trim().optional(),
    })
    .safeParse(Object.fromEntries(form));
  if (!parsed.success) return error("Completá fecha y número de comprobante");
  const d = parsed.data;
  const supabase = await db();

  const [{ data: p }, paramsBase, listaTramos] = await Promise.all([
    supabase.from("presupuestos").select("*, clientes(*), presupuesto_lineas(*)").eq("id", d.presupuesto_id).single(),
    parametros(),
    tramos(),
  ]);
  if (!p) return error("Presupuesto no encontrado");
  if (p.estado === "facturado") return error("El presupuesto ya está facturado");
  let c = p.clientes;
  // Cliente de la agencia que agrupa varias razones sociales (ej. ROMAR → Gemsa, Rolcar, BYD…): se factura a la
  // que corresponde a la marca del presupuesto; si tiene una sola, a esa.
  if (c && !c.sigma_cliente_id) {
    const { data: razones } = await supabase.from("clientes").select("*").eq("grupo_id", c.id).not("sigma_cliente_id", "is", null);
    const { data: marcasGrupo } = await supabase.from("marcas").select("nombre").eq("cliente_id", c.id);
    const marca = String(p.marca ?? "").trim().toUpperCase();
    const lista = razones ?? [];
    const nombreDe = (r: { nombre: unknown }) => String(r.nombre).toUpperCase();
    // Si ninguna razón social lleva el nombre de la marca, va a la «principal»: la única que no se llama como una marca
    // del cliente (ej. ARCA: Monster Energy es la de la marca Monster; el resto, Salta Refrescos).
    const marcas = (marcasGrupo ?? []).map((m) => String(m.nombre).toUpperCase());
    const principales = lista.filter((r) => !marcas.some((m) => nombreDe(r).includes(m)));
    const elegida =
      lista.length === 1
        ? lista[0]
        : (marca ? lista.find((r) => nombreDe(r).includes(marca)) : undefined) ?? (principales.length === 1 ? principales[0] : undefined);
    if (!elegida && lista.length > 1) return error(`${c.nombre} tiene varias razones sociales en Sigma: poné la marca del presupuesto (${lista.map((r) => r.nombre).join(", ")})`);
    if (elegida) c = elegida;
  }
  if (!c?.sigma_cliente_id) return error("El cliente no está vinculado a Sigma");
  if (c.sigma_tipo_iva == null || !c.sigma_condicion_venta) {
    return error("Completá tipo de IVA y condición de venta del cliente en Clientes");
  }

  const params = paramsDeArea(paramsBase, listaTramos, p.area_id, p.markup_tramo_fijo);
  const venta = resumenPresupuesto(p.presupuesto_lineas.map(lineaDesdeFila), [], params).venta;
  const facturaId = crypto.randomUUID();
  let payload;
  try {
    payload = construirImportFactura(configFacturacionDesdeEnv(), {
      id: facturaId,
      fecha: d.fecha,
      numeroComprobante: d.numero_comprobante,
      cliente: {
        sigmaClienteId: c.sigma_cliente_id,
        tipoIva: c.sigma_tipo_iva,
        condicionVenta: c.sigma_condicion_venta,
        vendedor: c.sigma_vendedor,
      },
      subtotal: venta,
      ivaPct: params.ivaPct,
      observacion: d.observacion || `${p.codigo ?? ""} - ${p.titulo}`.slice(0, 200),
      cae: d.cae_numero ? { numero: d.cae_numero, vencimiento: d.cae_vencimiento ?? "" } : null,
    });
  } catch (e) {
    return error((e as Error).message);
  }

  // El mismo comprobante no se manda dos veces a Sigma (ni este presupuesto se factura dos veces).
  const { data: yaMandadas } = await supabase.from("facturas").select("presupuesto_id, numero_comprobante, presupuestos(codigo)").neq("estado", "error");
  const igual = (yaMandadas ?? []).find((x) => x.presupuesto_id === p.id || claveComprobante(String(x.numero_comprobante ?? "")) === claveComprobante(payload.numeroComprobante));
  if (igual) {
    const cod = (igual.presupuestos as unknown as { codigo: string | null } | null)?.codigo ?? "otro presupuesto";
    return error(igual.presupuesto_id === p.id ? "Este presupuesto ya se mandó a Sigma: no se factura de nuevo." : `El comprobante ${payload.numeroComprobante} ya se mandó a Sigma con ${cod}.`);
  }

  const ins = await supabase.from("facturas").insert({
    id: facturaId,
    presupuesto_id: p.id,
    fecha: d.fecha,
    numero_comprobante: payload.numeroComprobante,
    subtotal: payload.subtotalMonto,
    iva: payload.ivaMonto,
    total: payload.totalMonto,
    sigma_payload: payload,
  });
  if (ins.error) return error(ins.error.message);

  try {
    const r = await sigmaRequest<{ responseText?: string }>("ImportFactura", { method: "POST", body: payload });
    await supabase
      .from("facturas")
      .update({ estado: "enviada", sigma_respuesta: r?.responseText ?? "OK", enviada_at: new Date().toISOString() })
      .eq("id", facturaId);
    await supabase.from("presupuestos").update({ estado: "facturado" }).eq("id", p.id);
    revalidatePath(`/presupuestos/${p.id}`);
    return { ok: true, mensaje: r?.responseText ?? "Factura importada en Sigma" };
  } catch (e) {
    const err = e as Error;
    await supabase
      .from("facturas")
      .update({ estado: "error", sigma_respuesta: err.message, sigma_error_kind: e instanceof SigmaError ? e.kind : null })
      .eq("id", facturaId);
    revalidatePath(`/presupuestos/${p.id}`);
    return error(err.message);
  }
}

export async function cerrarSesion() {
  const supabase = await createClient();
  await supabase.auth.signOut();
  redirect("/login");
}

/* ======================= Documento para el cliente ======================= */

/** Guarda el documento editado en Vista cliente (se llama solo, a medida que se escribe). Queda "sin terminar". */
export async function guardarDocumentoCliente(presupuestoId: string, html: string, firma: string): Promise<Resultado> {
  if (!z.string().uuid().safeParse(presupuestoId).success) return error("Presupuesto inválido");
  if (html.length > 1_000_000) return error("El documento es demasiado grande");
  const supabase = await db();
  const { error: e } = await supabase
    .from("documentos_cliente")
    .upsert({ presupuesto_id: presupuestoId, html, firma, terminado: false, updated_at: new Date().toISOString() });
  if (e) return error(e.message);
  revalidatePath("/pendientes");
  return { ok: true, mensaje: "Guardado" };
}

/** Al descargarlo (PDF o Word) deja de estar pendiente. */
export async function terminarDocumentoCliente(presupuestoId: string): Promise<Resultado> {
  if (!z.string().uuid().safeParse(presupuestoId).success) return error("Presupuesto inválido");
  const supabase = await db();
  const { error: e } = await supabase.from("documentos_cliente").update({ terminado: true }).eq("presupuesto_id", presupuestoId);
  if (e) return error(e.message);
  revalidatePath("/pendientes");
  return { ok: true, mensaje: "Listo" };
}

/** "Volver al original": borra lo editado; el documento se vuelve a armar con los datos del presupuesto. */
export async function borrarDocumentoCliente(presupuestoId: string): Promise<Resultado> {
  if (!z.string().uuid().safeParse(presupuestoId).success) return error("Presupuesto inválido");
  const supabase = await db();
  const { error: e } = await supabase.from("documentos_cliente").delete().eq("presupuesto_id", presupuestoId);
  if (e) return error(e.message);
  revalidatePath("/pendientes");
  return { ok: true, mensaje: "Volvió al original" };
}

/* ======================= Compras (facturas de compra) ======================= */

const fechaOpc = z.preprocess((v) => (v === "" ? null : v), z.string().regex(/^\d{4}-\d{2}-\d{2}$/, "Fecha inválida").nullable());

const facturaCompraSchema = z.object({
  id: z.string().uuid().optional(),
  proveedor_nombre: z.string().trim().min(1, "Falta el proveedor"),
  // Código en Sigma de un proveedor que todavía no está en la lista (si está, se toma de ahí).
  proveedor_sigma: textoOpc.optional(),
  empresa: z.enum(["0001", "0003"]),
  tipo: z.enum(COMPROBANTES.map((c) => c.id) as [string, ...string[]]),
  numero: z.string().trim().min(1, "Falta el número de factura").max(20, "El número tiene más de 20 caracteres"),
  fecha: z.string().regex(/^\d{4}-\d{2}-\d{2}$/, "Falta la fecha"),
  observaciones: textoOpc,
  items: z
    .array(
      z.object({
        cuenta_id: uuidOpc,
        descripcion: z.string().trim(),
        neto: num.min(0, "Los montos van en positivo (las notas de crédito restan solas)"),
        imp: z.enum(IMPS.map((i) => i.id) as [string, ...string[]]),
        presupuesto_id: uuidOpc,
        linea_id: uuidOpc,
        todo_presupuesto: z.boolean().optional(),
        destino: z.enum(["activaciones", "agencia"]).nullish(),
      }),
    )
    .min(1, "Cargá al menos una fila"),
  cuotas: z
    .array(
      z.object({
        numero: z.number().int().min(1),
        plazo: z.number().int().min(0).nullable(),
        vencimiento: fechaOpc,
        importe: num,
        pagada: z.boolean(),
        fecha_pago: fechaOpc,
      }),
    )
    .min(1),
});
export type FacturaCompraInput = z.infer<typeof facturaCompraSchema>;

/** Las páginas que muestran compras: la lista y los costos reales de cada presupuesto tocado. */
function revalidarCompras(presupuestos: (string | null)[]) {
  revalidatePath("/compras", "layout");
  revalidatePath("/pendientes");
  revalidatePath("/panel");
  for (const p of new Set(presupuestos)) if (p) revalidatePath(`/presupuestos/${p}/costos`);
}

export async function guardarFacturaCompra(input: FacturaCompraInput): Promise<{ ok: boolean; mensaje: string; id?: string }> {
  const parsed = facturaCompraSchema.safeParse(input);
  if (!parsed.success) return error(parsed.error.issues[0]?.message ?? "Datos inválidos");
  const { items, cuotas, ...f } = parsed.data;
  if (items.some((i) => !i.cuenta_id && !i.neto)) return error("Hay una fila vacía: completala o quitala");
  const supabase = await db();

  // Ya enviada a Sigma: ahí se corrige en Sigma. En la app solo se cambia cuenta, presupuesto, observación de las
  // filas y los pagos (para que el Panel quede bien); no se vuelve a mandar.
  if (f.id) {
    const ant = await supabase.from("facturas_compra").select("sigma_estado, empresa, tipo, numero, fecha, proveedor_nombre, facturas_compra_items(orden, neto, imp)").eq("id", f.id).single();
    if (ant.error) return error(ant.error.message);
    if (ant.data.sigma_estado === "enviada") {
      const viejos = (ant.data.facturas_compra_items as { orden: number; neto: number; imp: string }[]).sort((x, y) => x.orden - y.orden);
      const igual =
        ant.data.empresa === f.empresa &&
        ant.data.tipo === f.tipo &&
        ant.data.numero === f.numero &&
        ant.data.fecha === f.fecha &&
        ant.data.proveedor_nombre === f.proveedor_nombre &&
        viejos.length === items.length &&
        viejos.every((v, k) => Number(v.neto) === items[k].neto && v.imp === items[k].imp);
      if (!igual) return error("Esta factura ya está en Sigma: el proveedor, el comprobante, la fecha y los montos se corrigen en Sigma. Acá podés cambiar la cuenta, el presupuesto y los pagos.");
    }
  }

  // La misma factura del mismo proveedor no se carga dos veces.
  const { data: otras } = await supabase.from("facturas_compra").select("id, proveedor_nombre, tipo, numero, fecha");
  const claveFc = (x: { proveedor_nombre: string; tipo: string; numero: string }) => `${claveRazonSocial(x.proveedor_nombre)}|${x.tipo}|${claveComprobante(x.numero)}`;
  const igual = /\d/.test(claveComprobante(f.numero)) ? repetido((otras ?? []) as { id: string; proveedor_nombre: string; tipo: string; numero: string; fecha: string }[], claveFc(f), claveFc, f.id) : null;
  if (igual) return error(`Esta factura ya está cargada en la app (${igual.tipo} ${igual.numero} de ${igual.proveedor_nombre}, del ${igual.fecha}).`);

  // El proveedor se elige del Catálogo (los de Sigma tienen su código); si no está, se puede poner el código a mano.
  const prov = await supabase.from("proveedores").select("id, sigma_id").ilike("nombre", nombreExacto(f.proveedor_nombre)).limit(1).maybeSingle();
  const datos = {
    ...f,
    proveedor_id: prov.data?.id ?? null,
    proveedor_sigma: (prov.data?.sigma_id as string | null | undefined) ?? f.proveedor_sigma ?? null,
    updated_at: new Date().toISOString(),
  };

  const anteriores = f.id ? await supabase.from("facturas_compra_items").select("presupuesto_id").eq("factura_id", f.id) : null;
  const cerrado = await errorCostosCerrados(
    supabase,
    items.map((i) => i.presupuesto_id),
    (anteriores?.data ?? []).map((i) => i.presupuesto_id as string | null),
  );
  if (cerrado) return error(cerrado);
  const r = f.id
    ? await supabase.from("facturas_compra").update(datos).eq("id", f.id).select("id").single()
    : await supabase.from("facturas_compra").insert(datos).select("id").single();
  if (r.error) return error(r.error.message);
  const id = r.data.id as string;
  // Si había dado error al mandarla, al corregirla vuelve a "sin enviar".
  await supabase.from("facturas_compra").update({ sigma_estado: "sin_enviar", sigma_respuesta: null }).eq("id", id).eq("sigma_estado", "error");

  // Filas y cuotas se reemplazan enteras (es una sola factura, son pocas). Las percepciones no son de ningún presupuesto.
  for (const tabla of ["facturas_compra_items", "facturas_compra_cuotas"]) {
    const d = await supabase.from(tabla).delete().eq("factura_id", id);
    if (d.error) return error(d.error.message);
  }
  const ins = await supabase.from("facturas_compra_items").insert(
    items.map(({ destino, todo_presupuesto, ...i }, orden) => {
      const ppto = esPercepcion(i.imp) ? null : i.presupuesto_id;
      const linea = ppto ? i.linea_id : null;
      // El destino (personal de activaciones o agencia) solo vale sin presupuesto; «todo el presupuesto», sin línea.
      return { ...i, factura_id: id, orden, presupuesto_id: ppto, linea_id: linea, ...(ppto && !linea && todo_presupuesto ? { todo_presupuesto: true } : {}), ...(destino && !ppto ? { destino } : {}) };
    }),
  );
  if (ins.error) return error(ins.error.message);
  const insC = await supabase.from("facturas_compra_cuotas").insert(cuotas.map((c) => ({ ...c, factura_id: id, fecha_pago: c.pagada ? c.fecha_pago : null })));
  if (insC.error) return error(insC.error.message);

  revalidarCompras([...items.map((i) => i.presupuesto_id), ...(anteriores?.data ?? []).map((i) => i.presupuesto_id as string | null)]);
  return { ok: true, mensaje: "Factura guardada", id };
}

/**
 * Manda una factura de compra a Sigma (ImportCompras). Primero la valida sin grabar: si Sigma dice que algo no cierra,
 * no se manda nada. En Sigma queda pendiente hasta que alguien la graba desde "Ingresar compras (API)".
 */
export async function enviarCompraSigma(id: string): Promise<Resultado> {
  const supabase = await db();
  const [{ data: f, error: e }, cuentas] = await Promise.all([
    supabase.from("facturas_compra").select("*, facturas_compra_items(*)").eq("id", id).single(),
    supabase.from("cuentas_sigma").select("id, codigo, subcuenta"),
  ]);
  if (e || !f) return error(e?.message ?? "No existe la factura");
  if (f.sigma_estado === "enviada") return error("Ya está enviada a Sigma.");
  // Si alguien ya la cargó directo en Sigma, no se manda otra vez.
  if (f.proveedor_sigma) {
    const ya = await buscarCompraEnSigma(String(f.proveedor_sigma), String(f.numero));
    if (ya.error) return error(`No pude revisar en Sigma si ya está cargada (${ya.error}). Probá de nuevo en un rato.`);
    if (ya.encontrada) return error(`Esta factura ya está cargada en Sigma (${ya.encontrada.comprobante} del ${ya.encontrada.fecha}). No se manda de nuevo.`);
  }
  // Quién la manda: así en Sigma se distingue de lo que carga otra gente con el mismo usuario de la API.
  const { data: yo } = await supabase.auth.getUser();
  const { data: perfil } = yo.user ? await supabase.from("usuarios").select("nombre, email").eq("id", yo.user.id).maybeSingle() : { data: null };
  const quien = perfil?.nombre?.trim() || (perfil?.email ?? yo.user?.email ?? "").split("@")[0] || null;
  const items = (f.facturas_compra_items as Record<string, unknown>[]).sort((a, b) => Number(a.orden) - Number(b.orden));
  const armado = cuerpoImportCompras(
    {
      id: f.id,
      empresa: f.empresa,
      proveedor_sigma: f.proveedor_sigma,
      tipo: f.tipo,
      numero: f.numero,
      fecha: f.fecha,
      observaciones: f.observaciones,
      items: items.map((i) => ({ cuenta_id: (i.cuenta_id as string | null) ?? null, descripcion: String(i.descripcion ?? ""), neto: Number(i.neto), imp: String(i.imp) })),
    },
    new Map((cuentas.data ?? []).map((c) => [c.id as string, { codigo: Number(c.codigo), subcuenta: c.subcuenta == null ? null : Number(c.subcuenta) }])),
    quien,
  );
  if (!armado.ok) return error(armado.mensaje);

  const marcar = async (estado: "enviada" | "error", respuesta: string) => {
    await supabase
      .from("facturas_compra")
      .update({ sigma_estado: estado, sigma_respuesta: respuesta, ...(estado === "enviada" ? { sigma_enviada_at: new Date().toISOString() } : {}) })
      .eq("id", id);
    revalidarCompras([]);
  };
  try {
    // Para validar, sin id (así un Sigma viejo sin soloValidar no la graba).
    const validar: Record<string, unknown> = { ...armado.cuerpo, soloValidar: true };
    delete validar.id;
    const v = await sigmaRequest<{ ok: boolean; mensaje?: string }>("ImportCompras", { method: "POST", body: validar });
    if (!v?.ok) {
      await marcar("error", v?.mensaje ?? "Sigma no aceptó la factura");
      return error(`Sigma dice: ${v?.mensaje ?? "no aceptó la factura"}. No se mandó nada.`);
    }
    const r = await sigmaRequest<{ message?: string }>("ImportCompras", { method: "POST", body: armado.cuerpo });
    await marcar("enviada", r?.message ?? "registro insertado correctamente");
    return { ok: true, mensaje: "Enviada a Sigma. Queda para grabarla en Sigma desde \"Ingresar compras (API)\"." };
  } catch (err) {
    const mensaje = err instanceof SigmaError ? (mensajeSigma(err.body) ?? err.message) : err instanceof Error ? err.message : String(err);
    if (err instanceof SigmaError && err.status < 500) await marcar("error", mensaje);
    return error(`No se pudo mandar a Sigma: ${mensaje}`);
  }
}

/** El texto de error de Sigma ({"message": "..."}). */
function mensajeSigma(body: string): string | null {
  try {
    const j = JSON.parse(body);
    return j.message ?? j.mensaje ?? null;
  } catch {
    return body || null;
  }
}

export async function eliminarFacturaCompra(id: string): Promise<Resultado> {
  const supabase = await db();
  const items = await supabase.from("facturas_compra_items").select("presupuesto_id").eq("factura_id", id);
  const d = await supabase.from("facturas_compra").delete().eq("id", id);
  if (d.error) return error(d.error.message);
  revalidarCompras((items.data ?? []).map((i) => i.presupuesto_id as string | null));
  return { ok: true, mensaje: "Factura eliminada" };
}

/** Líneas de un presupuesto con su costo presupuestado, para imputar un ítem de compra a una de ellas. */
export async function lineasParaCompra(presupuestoId: string): Promise<{ id: string; concepto: string; costo: number }[]> {
  const supabase = await db();
  const { data } = await supabase.from("presupuesto_lineas").select("*").eq("presupuesto_id", presupuestoId).order("orden");
  return (data ?? [])
    .filter((l) => l.presupuestada !== false)
    .map((l) => ({ id: l.id as string, concepto: String(l.concepto ?? ""), costo: costoLinea(lineaDesdeFila(l)) }));
}

/** Marca una cuota de una factura de compra como pagada hoy (desde Pendientes). */
export async function marcarCuotaPagada(id: string): Promise<Resultado> {
  const supabase = await db();
  const { error: e } = await supabase.from("facturas_compra_cuotas").update({ pagada: true, fecha_pago: hoy() }).eq("id", id);
  if (e) return error(e.message);
  revalidatePath("/", "layout");
  return { ok: true, mensaje: "Cuota marcada como pagada" };
}

/** Alta o edición de una cuenta de Sigma (las del desplegable de Compras). */
export async function guardarCuentaSigma(_: Resultado, form: FormData): Promise<Resultado> {
  const parsed = z
    .object({
      id: z.string().uuid().optional(),
      codigo: z.coerce.number().int("El número de cuenta tiene que ser entero").positive("Falta el número de cuenta"),
      cuenta: z.string().trim().min(1, "Falta la cuenta").transform((s) => s.toUpperCase()),
      subcuenta: z.preprocess((v) => (v === "" || v == null ? null : v), z.coerce.number().int("La subcuenta tiene que ser un número entero").min(0).nullable()),
      nombre: z.string().trim().min(1, "Falta el nombre").transform((s) => s.toUpperCase()),
      area_id: uuidOpc,
    })
    .safeParse(Object.fromEntries(form));
  if (!parsed.success) return error(parsed.error.issues[0]?.message ?? "Revisá los datos");
  const { id, ...fila } = parsed.data;
  const supabase = await db();
  let orden: number | undefined;
  if (!id) {
    const { data } = await supabase.from("cuentas_sigma").select("orden").order("orden", { ascending: false }).limit(1).maybeSingle();
    orden = Number(data?.orden ?? 0) + 1;
  }
  const datos = { ...fila, activo: activoDe(form), ...(orden != null ? { orden } : {}) };
  const { error: e } = id ? await supabase.from("cuentas_sigma").update(datos).eq("id", id) : await supabase.from("cuentas_sigma").insert(datos);
  if (e) return error(e.code === "23505" ? "Ya existe esa cuenta con esa subcuenta" : e.message);
  revalidatePath("/configuracion");
  revalidatePath("/compras", "layout");
  return { ok: true, mensaje: id ? "Cuenta guardada" : "Cuenta agregada" };
}

/** Prueba la conexión con Sigma pidiendo la lista de clientes. */
export async function probarSigma(): Promise<Resultado> {
  await db();
  try {
    const clientes = await sigmaExportAll<unknown>("ExportClientes");
    return { ok: true, mensaje: `Sigma respondió bien (${clientes.length} clientes).` };
  } catch (e) {
    if (e instanceof SigmaError && (e.status === 401 || e.status === 403)) return error("Sigma rechazó el token: pedí uno nuevo a soporte de Sigma.");
    return error(`No se pudo conectar con Sigma: ${e instanceof Error ? e.message : String(e)}`);
  }
}

/** Trae de Sigma las cuentas usadas en facturas de proveedores del último año. No pisa el área de las que ya están. */
export async function traerCuentasSigma(): Promise<Resultado> {
  const supabase = await db();
  try {
    const hasta = hoy();
    const desde = sumarMeses(hasta, -12);
    const movs = await sigmaRequest<MovimientoSigma[]>("ExportMovimientosContables", {
      query: { desde, hasta, comprobante: "PRFA", empresa: EMPRESAS.map((x) => x.id).join(",") },
    });
    const traidas = cuentasDeMovimientos(movs ?? []);
    const [{ data: areas }, { data: existentes, error: e }] = await Promise.all([
      supabase.from("areas").select("id, prefijo"),
      supabase.from("cuentas_sigma").select("id, codigo, subcuenta, orden"),
    ]);
    if (e) return error(e.message);
    const areaDe = new Map((areas ?? []).map((a) => [a.prefijo as string, a.id as string]));
    const clave = (codigo: number, sub: number | null) => `${codigo}-${sub ?? ""}`;
    const ya = new Map((existentes ?? []).map((c) => [clave(Number(c.codigo), c.subcuenta == null ? null : Number(c.subcuenta)), c.id as string]));
    let orden = Math.max(0, ...(existentes ?? []).map((c) => Number(c.orden)));
    let nuevas = 0;
    for (const t of traidas) {
      const id = ya.get(clave(t.codigo, t.subcuenta));
      const r = id
        ? await supabase.from("cuentas_sigma").update({ cuenta: t.cuenta, nombre: t.nombre }).eq("id", id)
        : await supabase
            .from("cuentas_sigma")
            .insert({ codigo: t.codigo, cuenta: t.cuenta, subcuenta: t.subcuenta, nombre: t.nombre, area_id: (t.prefijo && areaDe.get(t.prefijo)) || null, orden: ++orden });
      if (r.error) return error(r.error.message);
      if (!id) nuevas++;
    }
    revalidatePath("/configuracion");
    revalidatePath("/compras", "layout");
    return { ok: true, mensaje: `${traidas.length} cuentas traídas de Sigma (${nuevas} nuevas).` };
  } catch (err) {
    return error(`No se pudo traer de Sigma: ${err instanceof Error ? err.message : String(err)}`);
  }
}

/** Mensaje de la sincronización de proveedores. */
function mensajeProveedores(r: Awaited<ReturnType<typeof sincronizarProveedoresSigma>>) {
  const unidos = r.unidos ? ` ${r.unidos} de los que ya tenían se unieron con el de Sigma.` : "";
  const sinUnir = r.sinUnir.length ? ` Sin unir (unilos a mano con ✏️): ${r.sinUnir.join(", ")}.` : "";
  return `${r.traidos} proveedores traídos de Sigma.${unidos}${sinUnir}`;
}

/** Trae de Sigma los proveedores al Catálogo (desde Configuración). */
export async function traerProveedoresSigma(): Promise<Resultado> {
  const supabase = await db();
  try {
    const r = await sincronizarProveedoresSigma(supabase);
    revalidatePath("/", "layout");
    return { ok: true, mensaje: mensajeProveedores(r) };
  } catch (err) {
    return error(`No se pudo traer de Sigma: ${err instanceof Error ? err.message : String(err)}`);
  }
}

/** Lo mismo, desde Catálogo › Proveedores. */
export async function sincronizarProveedores(): Promise<Resultado> {
  return traerProveedoresSigma();
}

/**
 * Une un proveedor cargado a mano con el de Sigma: le pasa sus rubros, emisoras y carteles, sus conceptos y sus
 * compras, y lo borra.
 */
export async function unirProveedor(_: Resultado, form: FormData): Promise<Resultado> {
  const parsed = z.object({ id: z.string().uuid(), sigma: z.string().trim().min(1, "Elegí el proveedor de Sigma") }).safeParse(Object.fromEntries(form));
  if (!parsed.success) return error(parsed.error.issues[0]?.message ?? "Revisá los datos");
  const supabase = await db();
  const { data: destino } = await supabase.from("proveedores").select("id, nombre").not("sigma_id", "is", null).ilike("nombre", nombreExacto(parsed.data.sigma)).limit(1).maybeSingle();
  if (!destino) return error("No encontré ese proveedor de Sigma: elegilo de la lista.");
  const viejo = parsed.data.id;
  if (destino.id === viejo) return error("Es el mismo proveedor.");

  const rubros = await supabase.from("proveedor_rubros").select("rubro_id").eq("proveedor_id", viejo);
  if (rubros.data?.length) {
    const r = await supabase
      .from("proveedor_rubros")
      .upsert(rubros.data.map((x) => ({ proveedor_id: destino.id, rubro_id: x.rubro_id })), { onConflict: "proveedor_id,rubro_id", ignoreDuplicates: true });
    if (r.error) return error(r.error.message);
  }
  for (const tabla of ["proveedor_medios", "conceptos", "facturas_compra"]) {
    const r = await supabase.from(tabla).update({ proveedor_id: destino.id }).eq("proveedor_id", viejo);
    if (r.error && r.error.code !== "42P01") return error(r.error.message);
  }
  const d = await supabase.from("proveedores").delete().eq("id", viejo);
  if (d.error) return error(d.error.message);
  revalidatePath("/", "layout");
  return { ok: true, mensaje: `Unido con ${destino.nombre}` };
}

/* ======================= Cerrar costos ======================= */

/** Cierra (o reabre) los costos de un presupuesto aprobado: cerrado, ya no se le imputan compras ni horas. */
export async function cambiarCostosCerrados(id: string, cerrar: boolean): Promise<Resultado> {
  if (!z.string().uuid().safeParse(id).success) return error("Presupuesto inválido");
  const supabase = await db();
  const { data: p, error: e } = await supabase.from("presupuestos").select("estado").eq("id", id).single();
  if (e || !p) return error(e?.message ?? "No existe el presupuesto");
  if (cerrar && !estaCongelado(p.estado as Estado)) return error("Los costos se cierran cuando el presupuesto está aprobado.");
  const r = await supabase.from("presupuestos").update({ costos_cerrados_at: cerrar ? new Date().toISOString() : null }).eq("id", id);
  if (r.error) return error(/costos_cerrados_at/.test(r.error.message) ? "Falta correr el SQL de «Cerrar costos» en Supabase." : r.error.message);
  revalidatePath(`/presupuestos/${id}/costos`);
  revalidatePath("/presupuestos");
  revalidatePath("/compras", "layout");
  revalidatePath("/personal");
  return { ok: true, mensaje: cerrar ? "Costos cerrados" : "Costos reabiertos" };
}

export type CompraYaEnSigma = { empresa: string; fecha: string; comprobante: string; total: number };

/**
 * ¿Esa factura de compra (proveedor + número) ya está cargada en Sigma? Busca las de ese proveedor de los
 * últimos 2 años, en las dos empresas. Sirve para avisar antes de cargarla otra vez.
 */
export async function buscarCompraEnSigma(proveedorSigma: string, numero: string): Promise<{ encontrada: CompraYaEnSigma | null; error?: string }> {
  const prov = proveedorSigma.trim();
  const clave = claveComprobante(numero);
  if (!prov || !/\d+-\d+/.test(clave)) return { encontrada: null };
  const desde = new Date(Date.now() - 730 * 86400000).toISOString().slice(0, 10);
  try {
    const fcs =
      (await sigmaRequest<{ empresa: string; fechaFactura: string; comprobanteTipo: string; comprobanteLetra: string; comprobanteNumero: string; total: number }[]>("ExportFacturasCompra", {
        query: { dde: desde, hta: hoy(), cta: prov.padStart(5, "0"), empresa: "0001,0003" },
      })) ?? [];
    const f = fcs.find((x) => claveComprobante(x.comprobanteNumero) === clave);
    return {
      encontrada: f ? { empresa: f.empresa, fecha: f.fechaFactura, comprobante: `${f.comprobanteTipo} ${f.comprobanteLetra} ${f.comprobanteNumero}`, total: Number(f.total) } : null,
    };
  } catch (e) {
    return { encontrada: null, error: e instanceof Error ? e.message : String(e) };
  }
}
