"use server";

import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { z } from "zod";
import { enviarCompraSigma, type Resultado } from "@/app/actions";
import { COMPROBANTES } from "@/lib/compras";
import { hoy } from "@/lib/formato";
import {
  claseDeTipo,
  claveNombre,
  deClaveImputacion,
  importesPorPresupuesto,
  nombrePeriodo,
  nombreDestino,
  nombreMes,
  conFormato,
  nombreProlijo,
  nombreSede,
  numeroLiquidacion,
  periodoDe,
  personaDeConnecteam,
  precioDe,
  proveedorHorasExtras,
  proveedorLiquidacion,
  repartirExtras,
  cuentaLiquidacion,
  sedeDeTurnos,
  sedeDeUbicacion,
  sumarDias,
  type Clase,
  type DatosPersona,
  type Destino,
  type Persona,
  type Sede,
  type TurnoConnecteam,
} from "@/lib/personal";
import { errorCostosCerrados } from "@/lib/servicios/costos-cerrados";
import { createClient } from "@/lib/supabase/server";

async function db() {
  const supabase = await createClient();
  const { data } = await supabase.auth.getClaims();
  if (!data?.claims) redirect("/login");
  return supabase;
}
type Db = Awaited<ReturnType<typeof db>>;

const error = (mensaje: string) => ({ ok: false, mensaje });
const sinTabla = (m: string) => (/personal/i.test(m) && /does not exist|schema cache/i.test(m) ? "Falta correr el SQL de Personal en Supabase." : m);
const escaparLike = (n: string) => n.replace(/[\\%_]/g, (c) => `\\${c}`);
const sede = z.enum(["tucuman", "salta"]);
const clase = z.enum(["ayudantes", "promotoras", "fijos"]);
const fechaIso = z.string().regex(/^\d{4}-\d{2}-\d{2}$/);

function revalidar(presupuestos: (string | null)[] = []) {
  revalidatePath("/personal");
  for (const p of new Set(presupuestos)) if (p) revalidatePath(`/presupuestos/${p}/costos`);
}

async function leerPersonas(supabase: Db): Promise<Persona[]> {
  const { data, error: e } = await supabase.from("personal").select("id, nombre, tipo, sede, precio_hora, horas_fijas, connecteam, activo");
  if (e) throw new Error(sinTabla(e.message));
  return (data ?? []).map((p) => ({ ...p, connecteam: (p.connecteam as string[] | null) ?? [] })) as Persona[];
}

/** El período de esa clase y sede que contiene la fecha (lo crea si no está). */
async function asegurarPeriodo(supabase: Db, c: Clase, s: Sede, fecha: string): Promise<string> {
  const { desde, hasta } = periodoDe(c, fecha);
  const { data: ya } = await supabase.from("personal_periodos").select("id").eq("clase", c).eq("sede", s).eq("desde", desde).maybeSingle();
  if (ya) return ya.id as string;
  const { data, error: e } = await supabase.from("personal_periodos").insert({ clase: c, sede: s, desde, hasta }).select("id").single();
  if (e) {
    // Si otro lo creó al mismo tiempo.
    const otra = await supabase.from("personal_periodos").select("id").eq("clase", c).eq("sede", s).eq("desde", desde).single();
    if (otra.data) return otra.data.id as string;
    throw new Error(sinTabla(e.message));
  }
  return data.id as string;
}

/** Los períodos de los días que fichó una persona (semanas si es ayudante, meses si es fijo). */
async function periodosDeTurnos(supabase: Db, persona: Persona, fechas: string[]) {
  if (persona.tipo === "promotora") return;
  const c = claseDeTipo(persona.tipo);
  const desdes = new Map(fechas.map((f) => [periodoDe(c, f).desde, f]));
  for (const f of desdes.values()) await asegurarPeriodo(supabase, c, persona.sede, f);
}

/** La sede de la persona sale de dónde fichó en Connecteam (la mayoría de sus turnos): si no coincide, se corrige. */
async function corregirSede(supabase: Db, persona: Persona, ubicaciones: (string | null)[]) {
  const sede = sedeDeTurnos(ubicaciones);
  if (!sede || sede === persona.sede) return;
  const r = await supabase.from("personal").update({ sede, updated_at: new Date().toISOString() }).eq("id", persona.id);
  if (!r.error) persona.sede = sede;
}

/* ======================= Reporte de Connecteam ======================= */

const turnoSchema = z.object({
  nombre: z.string().trim().min(1),
  fecha: fechaIso,
  entrada: z.string(),
  salida: z.string(),
  horas: z.number().min(0).max(48),
  nota: z.string().nullable(),
  ubicacion: z.string().nullable(),
});

export type ResultadoReporte = { ok: boolean; mensaje: string; mes?: string; sinIdentificar?: { nombre: string; sede: Sede }[] };

/**
 * Carga los turnos del reporte de Connecteam. Reconoce a cada persona por el nombre (o por como ya quedó
 * vinculada) y arma las semanas que hagan falta. Los nombres que no reconoce los devuelve para elegirlos a mano.
 */
export async function importarReporteConnecteam(turnos: TurnoConnecteam[]): Promise<ResultadoReporte> {
  const parsed = z.array(turnoSchema).min(1, "El reporte no tiene turnos con horas.").max(5000).safeParse(turnos);
  if (!parsed.success) return error(parsed.error.issues[0]?.message ?? "El reporte no se pudo leer");
  const supabase = await db();
  try {
    const filas = parsed.data.map((t) => ({ connecteam_nombre: t.nombre, fecha: t.fecha, entrada: t.entrada, salida: t.salida, horas: t.horas, nota: t.nota, ubicacion: t.ubicacion }));
    // Un mismo turno repetido en el archivo cuenta una vez.
    const unicos = [...new Map(filas.map((f) => [`${f.connecteam_nombre}|${f.fecha}|${f.entrada}`, f])).values()];
    const up = await supabase.from("personal_turnos").upsert(unicos, { onConflict: "connecteam_nombre,fecha,entrada" });
    if (up.error) return error(sinTabla(up.error.message));

    const personas = await leerPersonas(supabase);
    const sinIdentificar: { nombre: string; sede: Sede }[] = [];
    const nombres = [...new Set(unicos.map((t) => t.connecteam_nombre))];
    for (const n of nombres) {
      const suyos = unicos.filter((t) => t.connecteam_nombre === n);
      const p = personaDeConnecteam(n, personas.filter((x) => x.activo));
      if (!p) {
        sinIdentificar.push({ nombre: n, sede: sedeDeUbicacion(suyos.find((t) => t.ubicacion)?.ubicacion) });
        continue;
      }
      if (!p.connecteam.some((c) => claveNombre(c) === claveNombre(n))) {
        p.connecteam = [...p.connecteam, n];
        await supabase.from("personal").update({ connecteam: p.connecteam, updated_at: new Date().toISOString() }).eq("id", p.id);
      }
      await corregirSede(supabase, p, suyos.map((t) => t.ubicacion));
      await periodosDeTurnos(supabase, p, suyos.map((t) => t.fecha));
    }
    revalidar();
    const fechas = unicos.map((t) => t.fecha).sort();
    const mes = fechas[0].slice(0, 7);
    return {
      ok: true,
      mensaje: `${unicos.length} turnos cargados (${fechas[0].split("-").reverse().join("/")} al ${fechas.at(-1)!.split("-").reverse().join("/")}).` +
        (sinIdentificar.length ? ` Falta decir quién es ${sinIdentificar.length === 1 ? "1 persona" : `${sinIdentificar.length} personas`}.` : ""),
      mes,
      sinIdentificar,
    };
  } catch (e) {
    return error(e instanceof Error ? e.message : String(e));
  }
}

/** Dice quién es un nombre de Connecteam: una persona de la lista, o una nueva. Queda guardado para las próximas. */
export async function vincularConnecteam(input: { nombre: string; personaId: string | null; nueva?: { nombre: string; tipo: "ayudante" | "fijo"; sede: Sede } }): Promise<Resultado> {
  const parsed = z
    .object({
      nombre: z.string().trim().min(1),
      personaId: z.string().uuid().nullable(),
      nueva: z.object({ nombre: z.string().trim().min(2, "Escribí el nombre"), tipo: z.enum(["ayudante", "fijo"]), sede }).optional(),
    })
    .safeParse(input);
  if (!parsed.success) return error(parsed.error.issues[0]?.message ?? "Datos inválidos");
  const { nombre, personaId, nueva } = parsed.data;
  const supabase = await db();
  try {
    let persona: Persona | undefined;
    if (personaId) {
      persona = (await leerPersonas(supabase)).find((p) => p.id === personaId);
      if (!persona) return error("No encontré esa persona");
      if (!persona.connecteam.includes(nombre)) {
        const r = await supabase.from("personal").update({ connecteam: [...persona.connecteam, nombre], updated_at: new Date().toISOString() }).eq("id", persona.id);
        if (r.error) return error(r.error.message);
      }
    } else if (nueva) {
      const r = await supabase
        .from("personal")
        .insert({ nombre: nombreProlijo(nueva.nombre), tipo: nueva.tipo, sede: nueva.sede, connecteam: [nombre] })
        .select("id, nombre, tipo, sede, precio_hora, horas_fijas, connecteam, activo")
        .single();
      if (r.error) return error(r.error.code === "23505" ? "Ya hay una persona con ese nombre: elegila de la lista." : r.error.message);
      persona = { ...(r.data as Persona), connecteam: [nombre] };
    } else return error("Elegí quién es");
    const { data: turnos } = await supabase.from("personal_turnos").select("fecha, ubicacion").eq("connecteam_nombre", nombre);
    if (personaId) await corregirSede(supabase, persona, (turnos ?? []).map((t) => t.ubicacion as string | null));
    await periodosDeTurnos(supabase, persona, (turnos ?? []).map((t) => t.fecha as string));
    revalidar();
    return { ok: true, mensaje: `Listo: «${nombre}» es ${persona.nombre}.` };
  } catch (e) {
    return error(e instanceof Error ? e.message : String(e));
  }
}

/* ======================= Trabajos (imputación) ======================= */

const trabajoSchema = z.object({
  persona_id: z.string().uuid("Elegí la persona en todas las filas"),
  detalle: z.string().trim().max(500),
  horas: z.number().finite().min(0, "Las horas no pueden ser negativas").max(400),
  presupuesto_id: z.string().uuid().nullable(),
  destino: z.enum(["activaciones", "agencia"]).nullable(),
  cliente_id: z.string().uuid().nullable().optional(),
});
export type TrabajoInput = z.infer<typeof trabajoSchema>;

/** Guarda todo lo cargado en un período (reemplaza lo anterior). */
export async function guardarTrabajos(periodoId: string, trabajos: TrabajoInput[]): Promise<Resultado> {
  const parsed = z.array(trabajoSchema).safeParse(trabajos);
  if (!parsed.success) return error(parsed.error.issues[0]?.message ?? "Revisá las filas");
  const supabase = await db();
  const { data: per, error: e } = await supabase.from("personal_periodos").select("id, factura_id, facturas_compra(sigma_estado)").eq("id", periodoId).single();
  if (e || !per) return error(sinTabla(e?.message ?? "No existe el período"));
  if ((per.facturas_compra as unknown as { sigma_estado: string } | null)?.sigma_estado === "enviada")
    return error("La factura de este período ya está enviada a Sigma: no se puede cambiar.");
  const viejos = await supabase.from("personal_trabajos").select("presupuesto_id").eq("periodo_id", periodoId);
  const cerrado = await errorCostosCerrados(
    supabase,
    parsed.data.map((t) => t.presupuesto_id),
    (viejos.data ?? []).map((t) => t.presupuesto_id as string | null),
  );
  if (cerrado) return error(cerrado);
  const filas = parsed.data
    .filter((t) => t.horas > 0 || t.detalle)
    .map((t, i) => {
      const destino = t.presupuesto_id ? null : (t.destino ?? "agencia");
      return { ...t, destino, cliente_id: destino === "activaciones" ? (t.cliente_id ?? null) : null, periodo_id: periodoId, orden: i };
    });
  if (filas.some((t) => t.destino === "activaciones" && !t.cliente_id)) return error("En «Activaciones estándar» elegí el cliente.");
  const d = await supabase.from("personal_trabajos").delete().eq("periodo_id", periodoId);
  if (d.error) return error(d.error.message);
  if (filas.length) {
    const ins = await supabase.from("personal_trabajos").insert(filas);
    if (ins.error) return error(ins.error.message);
  }
  revalidar([...(viejos.data ?? []).map((t) => t.presupuesto_id as string | null), ...filas.map((t) => t.presupuesto_id)]);
  return { ok: true, mensaje: "Guardado" };
}

/** Empieza una quincena (promotoras) o semana a mano. */
export async function crearPeriodo(c: Clase, s: Sede, desde: string): Promise<Resultado> {
  const parsed = z.object({ c: clase, s: sede, desde: fechaIso }).safeParse({ c, s, desde });
  if (!parsed.success) return error("Datos inválidos");
  const supabase = await db();
  try {
    await asegurarPeriodo(supabase, c, s, desde);
    revalidar();
    return { ok: true, mensaje: "Listo" };
  } catch (e) {
    return error(e instanceof Error ? e.message : String(e));
  }
}

/* ======================= Pagos ======================= */

/** Marca pagadas a una o varias personas de un período (con la fecha, con qué y cuánto). */
export async function marcarPagos(periodoId: string, pagos: { persona_id: string; importe: number }[], fecha: string, con: string): Promise<Resultado> {
  const parsed = z
    .object({
      pagos: z.array(z.object({ persona_id: z.string().uuid(), importe: z.number().finite().min(0) })).min(1, "No hay nadie para pagar"),
      fecha: fechaIso,
      con: z.string().trim().min(1, "Elegí con qué se pagó"),
    })
    .safeParse({ pagos, fecha, con });
  if (!parsed.success) return error(parsed.error.issues[0]?.message ?? "Datos inválidos");
  const supabase = await db();
  const r = await supabase
    .from("personal_pagos")
    .upsert(parsed.data.pagos.map((p) => ({ periodo_id: periodoId, persona_id: p.persona_id, importe: p.importe, pagado_fecha: parsed.data.fecha, pagado_con: parsed.data.con })), {
      onConflict: "periodo_id,persona_id",
    });
  if (r.error) return error(sinTabla(r.error.message));
  await sincronizarCuota(supabase, periodoId);
  revalidar();
  return { ok: true, mensaje: parsed.data.pagos.length === 1 ? "Pago guardado" : `${parsed.data.pagos.length} pagos guardados` };
}

export async function desmarcarPago(periodoId: string, personaId: string): Promise<Resultado> {
  const supabase = await db();
  const r = await supabase.from("personal_pagos").update({ pagado_fecha: null, pagado_con: null, importe: null }).eq("periodo_id", periodoId).eq("persona_id", personaId);
  if (r.error) return error(r.error.message);
  await sincronizarCuota(supabase, periodoId);
  revalidar();
  return { ok: true, mensaje: "Pago quitado" };
}

/** La factura del período queda pagada (en Compras) cuando están pagados todos. */
async function sincronizarCuota(supabase: Db, periodoId: string) {
  const { data: per } = await supabase.from("personal_periodos").select("factura_id").eq("id", periodoId).maybeSingle();
  if (!per?.factura_id) return;
  const [{ data: trabajos }, { data: pagos }, { data: fijos }] = await Promise.all([
    supabase.from("personal_trabajos").select("persona_id, horas").eq("periodo_id", periodoId),
    supabase.from("personal_pagos").select("persona_id, pagado_fecha, importe").eq("periodo_id", periodoId),
    supabase.from("personal").select("id").eq("tipo", "fijo"),
  ]);
  const esFijo = new Set((fijos ?? []).map((p) => p.id as string));
  // Semana/quincena: los que tienen horas (menos los fijos, que se pagan a fin de mes). Mes de fijos: los que cobran algo.
  const deben = new Set([
    ...(trabajos ?? []).filter((t) => Number(t.horas) > 0 && !esFijo.has(t.persona_id as string)).map((t) => t.persona_id as string),
    ...(pagos ?? []).filter((p) => esFijo.has(p.persona_id as string) && Number(p.importe) > 0).map((p) => p.persona_id as string),
  ]);
  const pagados = new Map((pagos ?? []).filter((p) => p.pagado_fecha).map((p) => [p.persona_id as string, p.pagado_fecha as string]));
  const todos = [...deben].every((id) => pagados.has(id));
  const ultima = [...pagados.values()].sort().at(-1) ?? null;
  await supabase.from("facturas_compra_cuotas").update({ pagada: todos, fecha_pago: todos ? ultima : null }).eq("factura_id", per.factura_id);
}

/** Fijos: horas fijas de ese mes (si cambian por feriados, vacaciones…). */
export async function guardarHorasFijas(s: Sede, mes: string, personaId: string, horas: number | null): Promise<Resultado> {
  const parsed = z.object({ s: sede, mes: z.string().regex(/^\d{4}-\d{2}$/), personaId: z.string().uuid(), horas: z.number().min(0).max(400).nullable() }).safeParse({ s, mes, personaId, horas });
  if (!parsed.success) return error("Revisá las horas");
  const supabase = await db();
  try {
    const periodoId = await asegurarPeriodo(supabase, "fijos", s, `${mes}-01`);
    const r = await supabase.from("personal_pagos").upsert({ periodo_id: periodoId, persona_id: personaId, horas_fijas: horas }, { onConflict: "periodo_id,persona_id" });
    if (r.error) return error(r.error.message);
    revalidar();
    return { ok: true, mensaje: "Guardado" };
  } catch (e) {
    return error(e instanceof Error ? e.message : String(e));
  }
}

/** Fijos: marcar pagado el mes (asegura el período del mes). */
export async function pagarFijo(s: Sede, mes: string, personaId: string, importe: number, fecha: string, con: string): Promise<Resultado> {
  const supabase = await db();
  try {
    const periodoId = await asegurarPeriodo(supabase, "fijos", s, `${mes}-01`);
    return marcarPagos(periodoId, [{ persona_id: personaId, importe }], fecha, con);
  } catch (e) {
    return error(e instanceof Error ? e.message : String(e));
  }
}

/* ======================= Factura para Sigma ======================= */

const TIPOS_FACTURA = COMPROBANTES.filter((c) => c.id.startsWith("F")).map((c) => c.id) as [string, ...string[]];

/** Proveedor de Sigma (sincronizado en Catálogo) y su subcuenta, por el nombre (p. ej. «LIQ AYUDANTES TUCUMAN»). */
async function proveedorYCuenta(supabase: Db, nombre: string) {
  const c = cuentaLiquidacion(nombre);
  if (!c) return { error: `No sé a qué cuenta va «${nombre}».` } as const;
  const [{ data: prov }, { data: cuenta }] = await Promise.all([
    supabase.from("proveedores").select("id, nombre, sigma_id").ilike("nombre", escaparLike(nombre)).limit(1).maybeSingle(),
    supabase.from("cuentas_sigma").select("id").eq("codigo", c.codigo).eq("subcuenta", c.subcuenta).maybeSingle(),
  ]);
  if (!prov?.sigma_id) return { error: `No encontré el proveedor «${nombre}» de Sigma. Tocá «Sincronizar desde Sigma» en Catálogo › Proveedores.` } as const;
  if (cuenta) return { prov: prov as { id: string; nombre: string; sigma_id: string }, cuenta: cuenta as { id: string } };
  // Si la cuenta todavía no está en la lista, se agrega (CMV BTL).
  const { data: btl } = await supabase.from("areas").select("id").eq("prefijo", "BTL").maybeSingle();
  const ins = await supabase
    .from("cuentas_sigma")
    .insert({ codigo: c.codigo, cuenta: "CMV BTL", subcuenta: c.subcuenta, nombre: c.nombre, area_id: btl?.id ?? null, orden: 900 + c.subcuenta })
    .select("id")
    .single();
  if (ins.error) return { error: `No pude agregar la cuenta ${c.codigo}-${c.subcuenta} (${c.nombre}): ${ins.error.message}` } as const;
  return { prov: prov as { id: string; nombre: string; sigma_id: string }, cuenta: ins.data as { id: string } };
}

/**
 * Arma la factura de compra (empresa 0003, una fila por imputación) de un período, la guarda y la manda a Sigma.
 * Número: el año como punto de venta y el siguiente de ese proveedor en el año. Si había una sin enviar, la rehace.
 */
async function armarYEnviar(
  supabase: Db,
  a: { periodoId: string; vieja: { id: string; sigma_estado: string } | null; nombre: string; fecha: string; tipo: string; imp: string; titulo: string; importes: Map<string, { horas: number; importe: number }> },
): Promise<Resultado> {
  if (a.vieja?.sigma_estado === "enviada") return error("Ya está enviada a Sigma.");
  const pc = await proveedorYCuenta(supabase, a.nombre);
  if ("error" in pc) return error(pc.error!);
  const importes = [...a.importes.entries()].filter(([, x]) => x.importe > 0);
  if (!importes.length) return error("No hay nada para facturar.");
  const ids = importes.map(([k]) => deClaveImputacion(k).presupuesto_id).filter((x): x is string => !!x);
  const { data: presu } = ids.length ? await supabase.from("presupuestos").select("id, codigo").in("id", ids) : { data: [] };
  const codigo = new Map((presu ?? []).map((p) => [p.id as string, (p.codigo as string | null) ?? "Presupuesto"]));

  const anio = a.fecha.slice(0, 4);
  const { data: previas } = await supabase.from("facturas_compra").select("numero").eq("proveedor_nombre", pc.prov.nombre).like("numero", `${anio}-%`);
  const ultimo = Math.max(0, ...(previas ?? []).map((f) => Number(String(f.numero).split("-")[1]) || 0));
  if (a.vieja) await supabase.from("facturas_compra").delete().eq("id", a.vieja.id);

  const total = Math.round(importes.reduce((s, [, x]) => s + x.importe, 0) * 100) / 100;
  const { data: f, error: ef } = await supabase
    .from("facturas_compra")
    .insert({ proveedor_id: pc.prov.id, proveedor_nombre: pc.prov.nombre, proveedor_sigma: pc.prov.sigma_id, empresa: "0003", tipo: a.tipo, numero: numeroLiquidacion(anio, ultimo + 1), fecha: a.fecha, observaciones: a.titulo })
    .select("id, numero")
    .single();
  if (ef || !f) return error(ef?.message ?? "No se pudo armar la factura");
  const items = importes.map(([clave, x], i) => {
    const d = deClaveImputacion(clave);
    const nombre = d.presupuesto_id ? codigo.get(d.presupuesto_id) : nombreDestino(d.destino);
    return {
      factura_id: f.id,
      orden: i,
      cuenta_id: pc.cuenta.id,
      descripcion: x.horas > 0 ? `${nombre} · ${String(Math.round(x.horas * 100) / 100).replace(".", ",")} h` : (nombre ?? ""),
      neto: x.importe,
      imp: a.imp,
      ...d,
    };
  });
  const [ii, cc, pp] = await Promise.all([
    supabase.from("facturas_compra_items").insert(items),
    supabase.from("facturas_compra_cuotas").insert({ factura_id: f.id, numero: 1, plazo: 0, vencimiento: a.fecha, importe: total, pagada: false }),
    supabase.from("personal_periodos").update({ factura_id: f.id }).eq("id", a.periodoId),
  ]);
  const fallo = ii.error ?? cc.error ?? pp.error;
  if (fallo) return error(fallo.message);
  await sincronizarCuota(supabase, a.periodoId);
  revalidar(items.map((i) => i.presupuesto_id));
  const r = await enviarCompraSigma(f.id);
  revalidar();
  return r?.ok ? { ok: true, mensaje: `Factura ${f.numero} enviada a Sigma. Queda para grabarla desde «Ingresar compras (API)».` } : r;
}

const tipoImp = z.object({ tipo: z.enum(TIPOS_FACTURA), imp: z.enum(["EXE", "NGR"]) });

/** Factura de la semana (ayudantes) o quincena (promotoras): proveedor «LIQ AYUDANTES TUCUMAN»… Los fijos no van. */
export async function enviarLiquidacionSigma(periodoId: string, tipo: string, imp: "EXE" | "NGR"): Promise<Resultado> {
  const parsed = tipoImp.safeParse({ tipo, imp });
  if (!parsed.success) return error("Elegí el tipo de factura");
  const supabase = await db();
  const { data: per, error: e } = await supabase.from("personal_periodos").select("*, facturas_compra(id, sigma_estado)").eq("id", periodoId).single();
  if (e || !per) return error(sinTabla(e?.message ?? "No existe el período"));
  if (per.clase === "fijos") return error("Los fijos van en la factura de horas extras del mes.");
  const [personas, { data: trabajos }] = await Promise.all([
    leerPersonas(supabase),
    supabase.from("personal_trabajos").select("persona_id, horas, presupuesto_id, destino, cliente_id").eq("periodo_id", periodoId),
  ]);
  const porId = new Map(personas.map((p) => [p.id, p]));
  const lista = (trabajos ?? [])
    .filter((t) => porId.get(t.persona_id as string)?.tipo !== "fijo")
    .map((t) => ({ persona_id: t.persona_id as string, horas: Number(t.horas), presupuesto_id: (t.presupuesto_id as string | null) ?? null, destino: (t.destino as Destino | null) ?? null, cliente_id: (t.cliente_id as string | null) ?? null }));
  if (!lista.some((t) => t.horas > 0)) return error("No hay horas cargadas en este período.");
  const precio = (id: string) => precioDe(porId.get(id) ?? { tipo: "ayudante", precio_hora: null });
  return armarYEnviar(supabase, {
    periodoId,
    vieja: per.facturas_compra as unknown as { id: string; sigma_estado: string } | null,
    nombre: proveedorLiquidacion(per.clase as "ayudantes" | "promotoras", per.sede as Sede),
    fecha: per.hasta > hoy() ? hoy() : (per.hasta as string),
    tipo: parsed.data.tipo,
    imp: parsed.data.imp,
    titulo: `Liquidación ${nombrePeriodo(per.clase as Clase, per.desde, per.hasta)} · ${nombreSede(per.sede)}`,
    importes: importesPorPresupuesto(lista, precio),
  });
}

/**
 * Factura de horas extras de los fijos del mes (proveedor «HS EXTRAS AYUDANTES SALTA»…): lo que se les paga de más,
 * repartido entre los presupuestos en proporción a las horas que imputaron en las semanas del mes.
 */
export async function enviarFijosSigma(s: Sede, mes: string, tipo: string, imp: "EXE" | "NGR", extras: { persona_id: string; importe: number }[]): Promise<Resultado> {
  const parsed = z
    .object({ s: sede, mes: z.string().regex(/^\d{4}-\d{2}$/), extras: z.array(z.object({ persona_id: z.string().uuid(), importe: z.number().finite().min(0) })) })
    .merge(tipoImp)
    .safeParse({ s, mes, tipo, imp, extras });
  if (!parsed.success) return error("Revisá los datos");
  const total = Math.round(parsed.data.extras.reduce((t, x) => t + x.importe, 0) * 100) / 100;
  if (total <= 0) return error("No hay horas de más para facturar este mes.");
  const supabase = await db();
  let periodoId: string;
  try {
    periodoId = await asegurarPeriodo(supabase, "fijos", s, `${mes}-01`);
  } catch (e) {
    return error(e instanceof Error ? e.message : String(e));
  }
  const inicio = `${mes}-01`;
  const fin = sumarDias(`${mes}-28`, 4).slice(0, 7) + "-01";
  const ids = parsed.data.extras.map((x) => x.persona_id);
  const [{ data: per }, { data: semanas }] = await Promise.all([
    supabase.from("personal_periodos").select("hasta, facturas_compra(id, sigma_estado)").eq("id", periodoId).single(),
    supabase.from("personal_periodos").select("id").eq("clase", "ayudantes").eq("sede", s).gte("desde", inicio).lt("desde", fin),
  ]);
  const semanaIds = (semanas ?? []).map((x) => x.id as string);
  const { data: trabajos } = semanaIds.length
    ? await supabase.from("personal_trabajos").select("persona_id, horas, presupuesto_id, destino, cliente_id").in("periodo_id", semanaIds).in("persona_id", ids)
    : { data: [] };
  const imputado = importesPorPresupuesto(
    (trabajos ?? []).map((t) => ({ persona_id: t.persona_id as string, horas: Number(t.horas), presupuesto_id: (t.presupuesto_id as string | null) ?? null, destino: (t.destino as Destino | null) ?? null, cliente_id: (t.cliente_id as string | null) ?? null })),
    () => 1,
  );
  // Lo que se espera pagar a cada uno (para saber cuándo la factura queda pagada).
  await supabase.from("personal_pagos").upsert(
    parsed.data.extras.map((x) => ({ periodo_id: periodoId, persona_id: x.persona_id, importe: x.importe })),
    { onConflict: "periodo_id,persona_id", ignoreDuplicates: false },
  );
  const finMes = sumarDias(fin, -1);
  return armarYEnviar(supabase, {
    periodoId,
    vieja: (per?.facturas_compra as unknown as { id: string; sigma_estado: string } | null) ?? null,
    nombre: proveedorHorasExtras(s),
    fecha: finMes > hoy() ? hoy() : finMes,
    tipo: parsed.data.tipo,
    imp: parsed.data.imp,
    titulo: `Horas extras de fijos · ${nombreMes(mes)} · ${nombreSede(s)}`,
    importes: repartirExtras(total, imputado),
  });
}

/* ======================= Personas y datos bancarios ======================= */

const textoOpc = z.preprocess((v) => (typeof v === "string" && v.trim() === "" ? null : v), z.string().trim().max(300).nullable());
const numOpc = z.preprocess((v) => (v === "" || v == null ? null : String(v).replace(",", ".")), z.coerce.number().finite().min(0).nullable());

export async function guardarPersona(_: Resultado, form: FormData): Promise<Resultado> {
  const parsed = z
    .object({
      id: z.preprocess((v) => (v === "" ? undefined : v), z.string().uuid().optional()),
      nombre: z.string().trim().min(2, "Escribí nombre y apellido"),
      tipo: z.enum(["ayudante", "promotora", "fijo"]),
      sede,
      precio_hora: numOpc,
      horas_fijas: numOpc,
      cuil: textoOpc,
      cbu: textoOpc,
      alias: textoOpc,
      titular: textoOpc,
      telefono: textoOpc,
      nota: textoOpc,
      connecteam: z.string().optional(),
    })
    .safeParse(Object.fromEntries(form));
  if (!parsed.success) return error(parsed.error.issues[0]?.message ?? "Revisá los datos");
  const { id, connecteam, ...d } = parsed.data;
  const fila = {
    ...conFormato(d),
    nombre: nombreProlijo(d.nombre),
    connecteam: (connecteam ?? "").split(",").map((x) => x.trim()).filter(Boolean),
    activo: form.get("activo") != null ? true : !id,
    updated_at: new Date().toISOString(),
  };
  const supabase = await db();
  const r = id ? await supabase.from("personal").update(fila).eq("id", id) : await supabase.from("personal").insert(fila);
  if (r.error) return error(r.error.code === "23505" ? "Ya hay una persona con ese nombre." : sinTabla(r.error.message));
  revalidar();
  return { ok: true, mensaje: id ? "Guardado" : "Persona agregada" };
}

/** Carga (o completa) el personal desde las hojas «Datos Ayudantes» y «Datos Promotoras» del Excel. */
export async function importarPersonas(datos: DatosPersona[]): Promise<Resultado> {
  const parsed = z
    .array(
      z.object({
        nombre: z.string().trim().min(2),
        tipo: z.enum(["ayudante", "promotora", "fijo"]),
        sede,
        cuil: z.string().nullable(),
        cbu: z.string().nullable(),
        alias: z.string().nullable(),
        titular: z.string().nullable(),
        telefono: z.string().nullable(),
        nota: z.string().nullable(),
      }),
    )
    .min(1, "No encontré las hojas «Datos Ayudantes» o «Datos Promotoras».")
    .max(3000)
    .safeParse(datos);
  if (!parsed.success) return error(parsed.error.issues[0]?.message ?? "No se pudo leer el Excel");
  const supabase = await db();
  try {
    const actuales = await supabase.from("personal").select("id, nombre, cuil, cbu, alias, titular, telefono, nota");
    if (actuales.error) return error(sinTabla(actuales.error.message));
    const porClave = new Map((actuales.data ?? []).map((p) => [claveNombre(p.nombre as string), p]));
    let nuevas = 0;
    let completadas = 0;
    const vistas = new Set<string>();
    for (const p of parsed.data) {
      const k = claveNombre(p.nombre);
      if (!k || vistas.has(k)) continue;
      vistas.add(k);
      const ya = porClave.get(k);
      if (!ya) {
        const r = await supabase.from("personal").insert({ ...p, nombre: nombreProlijo(p.nombre) });
        if (!r.error) nuevas++;
        continue;
      }
      // Solo completa lo que estaba vacío (no pisa lo que ya corrigieron en la app), y le pone formato a lo que ya había.
      const cambios: Record<string, string | null> = Object.fromEntries((["cuil", "cbu", "alias", "titular", "telefono", "nota"] as const).filter((c) => !ya[c] && p[c]).map((c) => [c, p[c]]));
      const prolijo = conFormato({ cuil: ya.cuil as string | null, cbu: ya.cbu as string | null, alias: ya.alias as string | null, telefono: ya.telefono as string | null });
      for (const [c, v] of Object.entries(prolijo)) if (ya[c as keyof typeof ya] && v !== ya[c as keyof typeof ya]) cambios[c] = v;
      if (Object.keys(cambios).length) {
        await supabase.from("personal").update({ ...cambios, updated_at: new Date().toISOString() }).eq("id", ya.id);
        completadas++;
      }
    }
    revalidar();
    return { ok: true, mensaje: `${nuevas} personas nuevas${completadas ? ` y ${completadas} completadas` : ""}.` };
  } catch (e) {
    return error(e instanceof Error ? e.message : String(e));
  }
}

