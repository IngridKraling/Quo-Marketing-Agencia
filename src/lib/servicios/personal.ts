import "server-only";
import {
  claveNombre,
  estadoPeriodo,
  nombrePeriodo,
  precioDe,
  redondearHoras,
  sumarDias,
  type Clase,
  type Destino,
  type Persona,
  type PersonaPeriodo,
  type Sede,
} from "@/lib/personal";
import { createClient } from "@/lib/supabase/server";

export type TurnoVista = { fecha: string; entrada: string; salida: string; horas: number; nota: string | null };
export type TrabajoVista = { persona_id: string; detalle: string; horas: number; presupuesto_id: string | null; destino: Destino | null; cliente_id: string | null };
export type FacturaVista = { id: string; numero: string; tipo: string; estado: string; respuesta: string | null; total: number };
export type PeriodoVista = {
  id: string;
  clase: Clase;
  sede: Sede;
  desde: string;
  hasta: string;
  titulo: string;
  personas: (PersonaPeriodo & { turnos: TurnoVista[]; banco?: DatosBanco })[];
  trabajos: TrabajoVista[];
  factura: FacturaVista | null;
  cerrado: boolean;
};
export type DatosBanco = { cbu: string | null; alias: string | null; titular: string | null; cuil: string | null };
export type FijoVista = { id: string; nombre: string; precio: number; fijas: number | null; trabajadas: number; pago: PersonaPeriodo["pago"] };
export type OpcionPresupuesto = { id: string; codigo: string; titulo: string };
export type DatosLiquidacion = {
  error: string | null;
  periodos: PeriodoVista[];
  /** Para las quincenas que todavía no se empezaron (promotoras). */
  faltan: { desde: string; hasta: string; titulo: string }[];
  personas: { id: string; nombre: string }[];
  /** Todo el personal activo (para decir quién es un nombre de Connecteam). */
  todas: { id: string; nombre: string }[];
  presupuestos: OpcionPresupuesto[];
  clientes: { id: string; nombre: string }[];
  sinIdentificar: { nombre: string; horas: number }[];
  fijos: FijoVista[];
  /** Factura de horas extras de los fijos del mes. */
  facturaFijos: FacturaVista | null;
};

const datosBanco = (p: unknown): DatosBanco => {
  const x = p as Partial<DatosBanco>;
  return { cbu: x.cbu ?? null, alias: x.alias ?? null, titular: x.titular ?? null, cuil: x.cuil ?? null };
};

function facturaDe(x: unknown): FacturaVista | null {
  const f = x as { id: string; numero: string; tipo: string; sigma_estado: string; sigma_respuesta: string | null; facturas_compra_items: { neto: number }[] } | null | undefined;
  return f ? { id: f.id, numero: f.numero, tipo: f.tipo, estado: f.sigma_estado, respuesta: f.sigma_respuesta, total: f.facturas_compra_items.reduce((s, i) => s + Number(i.neto), 0) } : null;
}

const deTurnos = (personas: Persona[]) => {
  const porNombre = new Map<string, Persona>();
  for (const p of personas) for (const c of p.connecteam) porNombre.set(claveNombre(c), p);
  return (n: string) => porNombre.get(claveNombre(n)) ?? null;
};

/** Todo lo de un mes y sede para la pestaña Ayudantes o Promotoras. */
export async function datosLiquidacion(clase: Exclude<Clase, "fijos">, sede: Sede, mes: string, esperados: { desde: string; hasta: string }[]): Promise<DatosLiquidacion> {
  const supabase = await createClient();
  const vacio: DatosLiquidacion = { error: null, periodos: [], faltan: [], personas: [], todas: [], presupuestos: [], clientes: [], sinIdentificar: [], fijos: [], facturaFijos: null };
  const inicio = `${mes}-01`;
  const fin = sumarDias(`${mes}-28`, 4).slice(0, 7) + "-01"; // primer día del mes siguiente
  const [pers, pers2, presu, clis] = await Promise.all([
    supabase.from("personal").select("id, nombre, tipo, sede, precio_hora, horas_fijas, connecteam, activo, cbu, alias, titular, cuil").order("nombre"),
    supabase
      .from("personal_periodos")
      .select("*, facturas_compra(id, numero, tipo, sigma_estado, sigma_respuesta, facturas_compra_items(neto))")
      .in("clase", clase === "ayudantes" ? ["ayudantes", "fijos"] : ["promotoras"])
      .eq("sede", sede)
      .gte("desde", inicio)
      .lt("desde", fin)
      .order("desde"),
    supabase.from("presupuestos").select("*").is("eliminado_at", null).order("created_at", { ascending: false }),
    supabase.from("clientes").select("id, nombre").eq("activo", true).order("nombre"),
  ]);
  if (pers.error) return { ...vacio, error: pers.error.message };
  if (pers2.error) return { ...vacio, error: pers2.error.message };
  const personas = (pers.data ?? []).map((p) => ({ ...p, connecteam: (p.connecteam as string[] | null) ?? [] })) as Persona[];
  const porId = new Map(personas.map((p) => [p.id, p]));
  const periodos = (pers2.data ?? []).filter((p) => p.clase === clase);
  const mesFijos = (pers2.data ?? []).find((p) => p.clase === "fijos");

  const ids = (pers2.data ?? []).map((p) => p.id as string);
  const desdeMin = [inicio, ...periodos.map((p) => p.desde as string)].sort()[0];
  const hastaMax = [sumarDias(fin, -1), ...periodos.map((p) => p.hasta as string)].sort().at(-1)!;
  const [trab, pagos, turnos] = await Promise.all([
    ids.length ? supabase.from("personal_trabajos").select("*").in("periodo_id", ids).order("orden") : Promise.resolve({ data: [] }),
    ids.length ? supabase.from("personal_pagos").select("*").in("periodo_id", ids) : Promise.resolve({ data: [] }),
    clase === "ayudantes"
      ? supabase.from("personal_turnos").select("connecteam_nombre, fecha, entrada, salida, horas, nota").gte("fecha", desdeMin).lte("fecha", hastaMax).order("fecha").order("entrada")
      : Promise.resolve({ data: [] }),
  ]);
  const personaDe = deTurnos(personas);
  const turnosDe = (personaId: string, desde: string, hasta: string) =>
    (turnos.data ?? [])
      .filter((t) => t.fecha >= desde && t.fecha <= hasta && personaDe(t.connecteam_nombre as string)?.id === personaId)
      .map((t) => ({ fecha: t.fecha as string, entrada: t.entrada as string, salida: t.salida as string, horas: Number(t.horas), nota: (t.nota as string | null) ?? null }));
  const pagoDe = (periodoId: string, personaId: string) => {
    const p = (pagos.data ?? []).find((x) => x.periodo_id === periodoId && x.persona_id === personaId);
    return p ? { fecha: (p.pagado_fecha as string | null) ?? null, con: (p.pagado_con as string | null) ?? null, importe: p.importe == null ? null : Number(p.importe), horas_fijas: p.horas_fijas == null ? null : Number(p.horas_fijas) } : null;
  };

  const vistas: PeriodoVista[] = periodos.map((per) => {
    const trabajos = (trab.data ?? [])
      .filter((t) => t.periodo_id === per.id)
      .map((t) => ({
        persona_id: t.persona_id as string,
        detalle: (t.detalle as string) ?? "",
        horas: Number(t.horas),
        presupuesto_id: (t.presupuesto_id as string | null) ?? null,
        destino: (t.destino as Destino | null) ?? null,
        cliente_id: (t.cliente_id as string | null) ?? null,
      }));
    // Ayudantes: los de la sede que ficharon esa semana, más los que ya tienen algo cargado.
    const conTurnos = new Set<string>();
    if (clase === "ayudantes")
      for (const t of turnos.data ?? []) {
        if (t.fecha < per.desde || t.fecha > per.hasta) continue;
        const p = personaDe(t.connecteam_nombre as string);
        if (p && (p.tipo === "ayudante" || p.tipo === "fijo") && p.sede === sede) conTurnos.add(p.id);
      }
    const idsPersonas = [...new Set([...conTurnos, ...trabajos.map((t) => t.persona_id)])].filter((id) => porId.has(id));
    const lista = idsPersonas
      .map((id) => {
        const p = porId.get(id)!;
        const ts = clase === "ayudantes" ? turnosDe(id, per.desde, per.hasta) : [];
        const pago = pagoDe(per.id, id);
        return {
          id,
          nombre: p.nombre,
          precio: precioDe(p),
          fijo: p.tipo === "fijo",
          banco: datosBanco(p),
          fichadas: clase === "ayudantes" ? redondearHoras(ts.reduce((s, t) => s + t.horas, 0)) : null,
          turnos: ts,
          pago: pago ? { fecha: pago.fecha, con: pago.con, importe: pago.importe } : null,
        };
      })
      .sort((a, b) => a.nombre.localeCompare(b.nombre, "es"));
    const factura = facturaDe(per.facturas_compra);
    const e = estadoPeriodo(lista, trabajos);
    return {
      id: per.id as string,
      clase,
      sede,
      desde: per.desde as string,
      hasta: per.hasta as string,
      titulo: nombrePeriodo(clase, per.desde as string, per.hasta as string),
      personas: lista,
      trabajos,
      factura,
      cerrado: e.total > 0 && e.faltanImputar === 0 && e.faltaPagar === 0 && factura?.estado === "enviada",
    };
  });

  // Nombres de Connecteam del mes que no se sabe quiénes son.
  const sinIdentificar = new Map<string, number>();
  for (const t of turnos.data ?? []) if (!personaDe(t.connecteam_nombre as string)) sinIdentificar.set(t.connecteam_nombre as string, (sinIdentificar.get(t.connecteam_nombre as string) ?? 0) + Number(t.horas));

  // Fijos del mes: horas fijas contra trabajadas.
  const fijos: FijoVista[] =
    clase === "ayudantes"
      ? personas
          .filter((p) => p.tipo === "fijo" && p.sede === sede && p.activo)
          .map((p) => {
            const pago = mesFijos ? pagoDe(mesFijos.id as string, p.id) : null;
            return {
              id: p.id,
              nombre: p.nombre,
              precio: precioDe(p),
              fijas: pago?.horas_fijas ?? (p.horas_fijas == null ? null : Number(p.horas_fijas)),
              trabajadas: redondearHoras(turnosDe(p.id, inicio, sumarDias(fin, -1)).reduce((s, t) => s + t.horas, 0)),
              pago: pago ? { fecha: pago.fecha, con: pago.con, importe: pago.importe } : null,
            };
          })
          .sort((a, b) => a.nombre.localeCompare(b.nombre, "es"))
      : [];

  const tipoPersona = clase === "ayudantes" ? "ayudante" : "promotora";
  return {
    error: null,
    periodos: vistas,
    faltan: esperados.filter((x) => !vistas.some((v) => v.desde === x.desde)).map((x) => ({ ...x, titulo: nombrePeriodo(clase, x.desde, x.hasta) })),
    personas: personas.filter((p) => p.activo && p.tipo === tipoPersona && p.sede === sede).map((p) => ({ id: p.id, nombre: p.nombre })),
    // Para decir quién es un nombre del reporte: solo los de esta pestaña (ayudantes y fijos, o promotoras).
    todas: personas
      .filter((p) => p.activo && (clase === "ayudantes" ? p.tipo === "ayudante" || p.tipo === "fijo" : p.tipo === "promotora"))
      .map((p) => ({ id: p.id, nombre: p.nombre })),
    // Los de costos cerrados no se ofrecen (salvo que ya estén imputados en algún período del mes).
    presupuestos: (presu.data ?? []).filter((p) => !p.costos_cerrados_at || (trab.data ?? []).some((t) => t.presupuesto_id === p.id)).map((p) => ({ id: p.id as string, codigo: (p.codigo as string | null) ?? "", titulo: (p.titulo as string | null) ?? "" })),
    clientes: (clis.data ?? []).map((c) => ({ id: c.id as string, nombre: c.nombre as string })),
    facturaFijos: facturaDe(mesFijos?.facturas_compra),
    sinIdentificar: [...sinIdentificar.entries()].map(([nombre, horas]) => ({ nombre, horas: redondearHoras(horas) })).sort((a, b) => a.nombre.localeCompare(b.nombre, "es")),
    fijos,
  };
}

/** Lista completa del personal (pestaña Personas y datos bancarios). */
export async function listaPersonal() {
  const supabase = await createClient();
  const { data, error } = await supabase.from("personal").select("*").order("nombre");
  return { error: error?.message ?? null, personas: (data ?? []) as (Persona & { cuil: string | null; cbu: string | null; alias: string | null; titular: string | null; telefono: string | null; nota: string | null })[] };
}

/** Horas y costo del personal imputado a un presupuesto (para Costos reales). */
export async function personalDePresupuesto(presupuestoId: string) {
  const supabase = await createClient();
  const { data, error } = await supabase
    .from("personal_trabajos")
    .select("horas, persona_id, personal(nombre, tipo, precio_hora), personal_periodos(clase, desde, hasta)")
    .eq("presupuesto_id", presupuestoId);
  if (error) return null;
  const filas = (data ?? []).map((t) => {
    const p = t.personal as unknown as { nombre: string; tipo: Persona["tipo"]; precio_hora: number | null };
    const per = t.personal_periodos as unknown as { clase: Clase; desde: string; hasta: string };
    return { clase: per.clase, horas: Number(t.horas), costo: Number(t.horas) * precioDe(p) };
  });
  const de = (c: Clase) => filas.filter((f) => f.clase === c).reduce((s, f) => ({ horas: s.horas + f.horas, costo: s.costo + f.costo }), { horas: 0, costo: 0 });
  return { ayudantes: de("ayudantes"), promotoras: de("promotoras") };
}
