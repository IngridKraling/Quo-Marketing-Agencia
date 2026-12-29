/**
 * Liquidación del personal (ayudantes, promotoras y fijos): funciones puras.
 * Ayudantes: por semana (lunes a domingo), con las horas fichadas en Connecteam.
 * Promotoras: por quincena, cargadas a mano. Fijos: por mes, horas fijas contra trabajadas.
 */
import { palabras } from "./proveedores-sigma";
import { fechaDeExcel, type Celda, type Hoja } from "./xlsx-leer";

export type Clase = "ayudantes" | "promotoras" | "fijos";
export type TipoPersona = "ayudante" | "promotora" | "fijo";
export type Sede = "tucuman" | "salta";

export const SEDES: { id: Sede; nombre: string; factura: string }[] = [
  { id: "tucuman", nombre: "Tucumán", factura: "TUCUMAN" },
  { id: "salta", nombre: "Salta", factura: "SALTA" },
];
export const TIPOS: { id: TipoPersona; nombre: string; clase: Clase }[] = [
  { id: "ayudante", nombre: "Ayudante", clase: "ayudantes" },
  { id: "promotora", nombre: "Promotora", clase: "promotoras" },
  { id: "fijo", nombre: "Fijo", clase: "fijos" },
];
/** Precio por hora si la persona no tiene uno propio. */
export const PRECIO_HORA: Record<TipoPersona, number> = { ayudante: 6200, promotora: 9300, fijo: 9556 };
/** Con qué se paga (los nombres de las cuentas en Sigma). */
export const CUENTAS_PAGO = ["MERCADO PAGO CTA CTE (QUO)", "MACRO CTA CTE (QUO)"] as const;

export const nombreSede = (s: string) => SEDES.find((x) => x.id === s)?.nombre ?? s;
export const nombreTipo = (t: string) => TIPOS.find((x) => x.id === t)?.nombre ?? t;
export const claseDeTipo = (t: TipoPersona): Clase => TIPOS.find((x) => x.id === t)!.clase;

export type Persona = {
  id: string;
  nombre: string;
  tipo: TipoPersona;
  sede: Sede;
  precio_hora: number | null;
  horas_fijas: number | null;
  connecteam: string[];
  activo: boolean;
};
export const precioDe = (p: Pick<Persona, "tipo" | "precio_hora">) => (p.precio_hora != null ? Number(p.precio_hora) : PRECIO_HORA[p.tipo]);

/** "  jose   gonzales " → "Jose Gonzales": así el nombre queda escrito siempre igual. */
export function nombreProlijo(nombre: string): string {
  return nombre
    .trim()
    .replace(/\s+/g, " ")
    .toLocaleLowerCase("es")
    .replace(/(^|[\s-])(\p{L})/gu, (_, sep: string, l: string) => sep + l.toLocaleUpperCase("es"));
}

/* ------------------- Datos bancarios con formato siempre igual ------------------- */

const digitos = (s: string) => s.replace(/\D/g, "");

/** CUIL: 20-12345678-9 (si son 11 números). Un DNI suelto queda en números. */
export function formatoCuil(v: string | null | undefined): string | null {
  const t = (v ?? "").trim();
  if (!t) return null;
  const d = digitos(t);
  if (d.length === 11) return `${d.slice(0, 2)}-${d.slice(2, 10)}-${d.slice(10)}`;
  return d.length >= 7 && d.length <= 8 ? d : t;
}

/** CBU / CVU: solo números. Si en la columna anotaron algo con letras (un alias), queda como está. */
export function formatoCbu(v: string | null | undefined): string | null {
  const t = (v ?? "").trim();
  if (!t) return null;
  return /[a-z]/i.test(t) ? t : digitos(t) || null;
}

/** Alias: en mayúsculas y sin espacios. */
export function formatoAlias(v: string | null | undefined): string | null {
  const t = (v ?? "").replace(/\s+/g, "").toLocaleUpperCase("es");
  return t || null;
}

/** Características de 3 números (las demás, salvo 11, son de 4). */
const CARACT_3 = new Set("220 221 223 230 236 237 249 260 261 263 264 266 280 291 294 297 298 299 341 342 343 345 348 351 353 358 362 364 370 376 379 380 381 383 385 387 388".split(" "));

/** Teléfono: característica + número, sin 0, 15, 54 ni 9: «387 4123456». Si no se entiende, queda como está. */
export function formatoTelefono(v: string | null | undefined): string | null {
  const t = (v ?? "").trim();
  if (!t) return null;
  let d = digitos(t);
  if (d.startsWith("54")) d = d.slice(2);
  if (d.startsWith("9") && d.length === 11) d = d.slice(1);
  if (d.startsWith("0")) d = d.slice(1);
  // 0387 15 4123456 → 387 4123456
  const largo = d.startsWith("11") ? 2 : CARACT_3.has(d.slice(0, 3)) ? 3 : 4;
  if (d.length === 12 && d.slice(largo, largo + 2) === "15") d = d.slice(0, largo) + d.slice(largo + 2);
  if (d.length !== 10) return t;
  return `${d.slice(0, largo)} ${d.slice(largo)}`;
}

/** Los cuatro datos con su formato. */
export const conFormato = <T extends { cuil?: string | null; cbu?: string | null; alias?: string | null; telefono?: string | null }>(p: T): T => ({
  ...p,
  ...("cuil" in p ? { cuil: formatoCuil(p.cuil) } : {}),
  ...("cbu" in p ? { cbu: formatoCbu(p.cbu) } : {}),
  ...("alias" in p ? { alias: formatoAlias(p.alias) } : {}),
  ...("telefono" in p ? { telefono: formatoTelefono(p.telefono) } : {}),
});

/** Para comparar nombres: sin tildes, mayúsculas ni espacios de más. */
export const claveNombre = (n: string) => palabras(n).join(" ");

/**
 * La persona de la lista que corresponde a un nombre de Connecteam: la que ya lo tiene anotado, o la que tiene
 * las mismas palabras (en cualquier orden), o una sola cuyas palabras contienen a las otras (al menos 2):
 * "Cristian Choque" = "Cristian Leonardo Choque Cruz". Si hay dudas, null (se elige a mano una vez).
 */
export function personaDeConnecteam<T extends Pick<Persona, "nombre" | "connecteam">>(nombre: string, personas: T[]): T | null {
  const k = claveNombre(nombre);
  if (!k) return null;
  const anotada = personas.filter((p) => p.connecteam.some((c) => claveNombre(c) === k));
  if (anotada.length) return anotada.length === 1 ? anotada[0] : null;
  const mias = k.split(" ");
  const iguales = personas.filter((p) => sinOrden(p.nombre) === sinOrden(nombre));
  if (iguales.length) return iguales.length === 1 ? iguales[0] : null;
  const contiene = (a: string[], b: string[]) => b.every((x) => a.includes(x));
  const parecidas = personas.filter((p) => {
    const otras = palabras(p.nombre);
    return Math.min(otras.length, mias.length) >= 2 && (contiene(otras, mias) || contiene(mias, otras));
  });
  return parecidas.length === 1 ? parecidas[0] : null;
}
const sinOrden = (n: string) => palabras(n).sort().join(" ");

/* ----------------------------- Fechas y períodos ----------------------------- */

const aFecha = (iso: string) => new Date(`${iso}T12:00:00Z`);
const aIso = (d: Date) => d.toISOString().slice(0, 10);
export const sumarDias = (iso: string, dias: number) => aIso(new Date(aFecha(iso).getTime() + dias * 864e5));
const finDeMes = (iso: string) => {
  const d = aFecha(iso);
  return aIso(new Date(Date.UTC(d.getUTCFullYear(), d.getUTCMonth() + 1, 0, 12)));
};

/** El período (desde, hasta) en el que cae una fecha: semana de lunes a domingo, quincena o mes. */
export function periodoDe(clase: Clase, iso: string): { desde: string; hasta: string } {
  if (clase === "ayudantes") {
    const dia = (aFecha(iso).getUTCDay() + 6) % 7; // lunes = 0
    const desde = sumarDias(iso, -dia);
    return { desde, hasta: sumarDias(desde, 6) };
  }
  const mes = iso.slice(0, 8);
  if (clase === "promotoras") return Number(iso.slice(8, 10)) <= 15 ? { desde: `${mes}01`, hasta: `${mes}15` } : { desde: `${mes}16`, hasta: finDeMes(iso) };
  return { desde: `${mes}01`, hasta: finDeMes(iso) };
}

/** Los períodos que arrancan en un mes ("2026-12"), en orden. */
export function periodosDelMes(clase: Clase, mes: string): { desde: string; hasta: string }[] {
  const primero = `${mes}-01`;
  if (clase !== "ayudantes") {
    const lista = [periodoDe(clase, primero)];
    if (clase === "promotoras") lista.push(periodoDe(clase, `${mes}-16`));
    return lista;
  }
  const res: { desde: string; hasta: string }[] = [];
  let p = periodoDe(clase, primero);
  if (p.desde < primero) p = periodoDe(clase, sumarDias(p.desde, 7));
  while (p.desde.slice(0, 7) === mes) {
    res.push(p);
    p = periodoDe(clase, sumarDias(p.desde, 7));
  }
  return res;
}

export const mesSiguiente = (mes: string, n: number) => {
  const [a, m] = mes.split("-").map(Number);
  const d = new Date(Date.UTC(a, m - 1 + n, 1));
  return aIso(d).slice(0, 7);
};
const MESES = ["Enero", "Febrero", "Marzo", "Abril", "Mayo", "Junio", "Julio", "Agosto", "Septiembre", "Octubre", "Noviembre", "Diciembre"];
export const nombreMes = (mes: string) => `${MESES[Number(mes.slice(5, 7)) - 1]} ${mes.slice(0, 4)}`;
const dm = (iso: string) => `${iso.slice(8, 10)}/${iso.slice(5, 7)}`;
/** "Semana 21 al 27/12", "1ª quincena (01 al 15/12)", "Diciembre 2026". */
export function nombrePeriodo(clase: Clase, desde: string, hasta: string): string {
  if (clase === "ayudantes") return `Semana ${desde.slice(8, 10)}${desde.slice(5, 7) === hasta.slice(5, 7) ? "" : "/" + desde.slice(5, 7)} al ${dm(hasta)}`;
  if (clase === "promotoras") return `${desde.slice(8, 10) === "01" ? "1ª" : "2ª"} quincena (${desde.slice(8, 10)} al ${dm(hasta)})`;
  return nombreMes(desde.slice(0, 7));
}

/* ----------------------------- Horas ----------------------------- */

/**
 * Redondeo a la media hora como lo hacen a mano: hasta 14 minutos se pierden (10 min → abajo), de 15 a 44 es
 * media hora (25 min → 30) y de 45 en adelante, la hora siguiente.
 */
export function redondearHoras(horas: number): number {
  const minutos = Math.round(horas * 60);
  const enteras = Math.floor(minutos / 60);
  const resto = minutos - enteras * 60;
  return enteras + (resto < 15 ? 0 : resto < 45 ? 0.5 : 1);
}

/** "02:47" → 2,783… horas. */
export function horasDeTexto(t: Celda): number {
  if (typeof t === "number") return t * 24; // si viniera como hora de Excel
  const m = /^(\d+):(\d{2})/.exec(String(t ?? "").trim());
  return m ? Number(m[1]) + Number(m[2]) / 60 : 0;
}

/** Horas en texto corto: 7,9 h. */
export const textoHoras = (h: number) => `${(Math.round(h * 10) / 10).toLocaleString("es-AR")} h`;

/* ----------------------------- Reporte de Connecteam ----------------------------- */

export type TurnoConnecteam = { nombre: string; fecha: string; entrada: string; salida: string; horas: number; nota: string | null; ubicacion: string | null };

/**
 * Turnos del reporte de Connecteam (Time Clock › Timesheet › exportar): la hoja «All Employees». El nombre viene
 * solo en la primera fila de cada persona; las de abajo son sus otros turnos.
 */
export function turnosDeReporte(hojas: Hoja[]): TurnoConnecteam[] {
  const hoja = hojas.find((h) => /all employees/i.test(h.nombre)) ?? hojas[0];
  if (!hoja) return [];
  const enc = (hoja.filas[0] ?? []).map((c) => String(c ?? "").trim().toLowerCase());
  const col = (n: string) => enc.indexOf(n);
  const c = {
    nombre: col("first name"),
    apellido: col("last name"),
    fecha: col("start date"),
    entrada: col("in"),
    salida: col("out"),
    horas: col("shift hours"),
    nota: col("employee notes"),
    ubicacion: col("start - location"),
  };
  if (c.nombre < 0 || c.fecha < 0 || c.horas < 0) throw new Error("No parece el reporte de Connecteam: falta la hoja «All Employees» con First name, Start Date y Shift hours.");
  const res: TurnoConnecteam[] = [];
  let actual = "";
  for (const fila of hoja.filas.slice(1)) {
    const nombre = [fila[c.nombre], fila[c.apellido]].map((x) => String(x ?? "").trim()).filter(Boolean).join(" ");
    if (nombre) actual = nombre.replace(/\s+/g, " ");
    const f = fila[c.fecha];
    const horas = horasDeTexto(fila[c.horas]);
    if (!actual || f == null || f === "" || horas <= 0) continue;
    const fecha = typeof f === "number" ? fechaDeExcel(f) : /^\d{4}-\d{2}-\d{2}/.test(String(f)) ? String(f).slice(0, 10) : fechaDDMM(String(f));
    if (!fecha) continue;
    const texto = (i: number) => (i >= 0 && fila[i] != null && String(fila[i]).trim() ? String(fila[i]).trim() : null);
    res.push({ nombre: actual, fecha, entrada: texto(c.entrada) ?? "", salida: texto(c.salida) ?? "", horas: Math.round(horas * 100) / 100, nota: texto(c.nota), ubicacion: texto(c.ubicacion) });
  }
  return res;
}
const fechaDDMM = (t: string) => {
  const m = /^(\d{1,2})\/(\d{1,2})\/(\d{4})/.exec(t.trim());
  return m ? `${m[3]}-${m[2].padStart(2, "0")}-${m[1].padStart(2, "0")}` : null;
};

/** La sede según dónde fichó (el GPS de Connecteam): Salta o Jujuy → Salta; si no, Tucumán. */
export const sedeDeUbicacion = (ubicacion: string | null | undefined): Sede => (/salta|jujuy/i.test(ubicacion ?? "") ? "salta" : "tucuman");

/** La sede donde fichó la mayoría de los turnos que traen ubicación (null si ninguno la trae). */
export function sedeDeTurnos(ubicaciones: (string | null | undefined)[]): Sede | null {
  const con = ubicaciones.filter((u): u is string => !!u?.trim());
  if (!con.length) return null;
  const salta = con.filter((u) => sedeDeUbicacion(u) === "salta").length;
  return salta * 2 > con.length ? "salta" : salta * 2 < con.length ? "tucuman" : null;
}

/* ----------------------------- Excel de datos del personal ----------------------------- */

export type DatosPersona = {
  nombre: string;
  tipo: TipoPersona;
  sede: Sede;
  cuil: string | null;
  cbu: string | null;
  alias: string | null;
  titular: string | null;
  telefono: string | null;
  nota: string | null;
};

/** Las hojas «Datos Ayudantes» y «Datos Promotoras» de la planilla de liquidación. */
export function personasDeExcel(hojas: Hoja[]): DatosPersona[] {
  const res: DatosPersona[] = [];
  for (const hoja of hojas) {
    const tipo: TipoPersona | null = /datos\s+ayudantes/i.test(hoja.nombre) ? "ayudante" : /datos\s+promotoras/i.test(hoja.nombre) ? "promotora" : null;
    if (!tipo) continue;
    const enc = (hoja.filas[0] ?? []).map((c) => String(c ?? "").trim().toLowerCase());
    const col = (re: RegExp) => enc.findIndex((e) => re.test(e));
    const c = { nombre: col(/^nombre/), cuil: col(/cuil|dni/), cbu: col(/^cbu$|^cbu\b(?!\s*2)/), alias: col(/^alias$/), titular: col(/titu/), tel: col(/tel/) };
    for (const fila of hoja.filas.slice(1)) {
      const txt = (i: number) => (i >= 0 && fila[i] != null && String(fila[i]).trim() ? String(fila[i]).trim() : null);
      const nombre = txt(c.nombre);
      if (!nombre || /^banco:/i.test(nombre)) continue;
      // La sede o una aclaración quedan en las columnas sin título.
      const sueltas = fila.map((x, i) => (enc[i] ? null : x)).filter((x) => x != null && String(x).trim()).map((x) => String(x).trim());
      const salta = sueltas.some((x) => /^salta$/i.test(x));
      const cuil = fila[c.cuil];
      res.push(conFormato({
        nombre: nombreProlijo(nombre),
        tipo,
        sede: salta ? "salta" : "tucuman",
        cuil: cuil == null || cuil === "" ? null : typeof cuil === "number" ? String(Math.round(cuil)) : String(cuil).trim(),
        cbu: txt(c.cbu),
        alias: txt(c.alias),
        titular: txt(c.titular),
        telefono: txt(c.tel),
        nota: sueltas.filter((x) => !/^salta$/i.test(x)).join(" · ") || null,
      }));
    }
  }
  return res;
}

/* ----------------------------- Cuentas de la liquidación ----------------------------- */

/** A qué va un trabajo sin presupuesto: activaciones estándar (se facturan juntas a fin de mes) o agencia (interno). */
export type Destino = "activaciones" | "agencia";
export const DESTINOS: { id: Destino; nombre: string }[] = [
  { id: "activaciones", nombre: "Activaciones estándar" },
  { id: "agencia", nombre: "Agencia (interno)" },
];
export const nombreDestino = (d: string | null | undefined) => DESTINOS.find((x) => x.id === d)?.nombre ?? DESTINOS[1].nombre;
export type Trabajo = { persona_id: string; horas: number; presupuesto_id: string | null; destino?: Destino | null; cliente_id?: string | null };
/** Clave de la imputación: el id del presupuesto, «agencia» o «activaciones|<cliente>». */
export const claveImputacion = (t: Pick<Trabajo, "presupuesto_id" | "destino" | "cliente_id">) =>
  t.presupuesto_id ?? (t.destino === "activaciones" ? `activaciones|${t.cliente_id ?? ""}` : "agencia");
/** Lo contrario de `claveImputacion`. */
export function deClaveImputacion(k: string): { presupuesto_id: string | null; destino: Destino | null; cliente_id: string | null } {
  if (k === "agencia") return { presupuesto_id: null, destino: "agencia", cliente_id: null };
  if (k.startsWith("activaciones|")) return { presupuesto_id: null, destino: "activaciones", cliente_id: k.slice(13) || null };
  return { presupuesto_id: k, destino: null, cliente_id: null };
}

/** Horas e importe de cada persona en un período (lo imputado en trabajos × su precio). */
export function importesPorPersona(trabajos: Trabajo[], precio: (personaId: string) => number) {
  const m = new Map<string, { horas: number; importe: number }>();
  for (const t of trabajos) {
    const x = m.get(t.persona_id) ?? { horas: 0, importe: 0 };
    x.horas += Number(t.horas) || 0;
    x.importe = Math.round(x.horas * precio(t.persona_id) * 100) / 100;
    m.set(t.persona_id, x);
  }
  return m;
}

/** Lo que va a la factura: el importe agrupado por imputación (ver `claveImputacion`). */
export function importesPorPresupuesto(trabajos: Trabajo[], precio: (personaId: string) => number) {
  const m = new Map<string, { horas: number; importe: number }>();
  for (const t of trabajos) {
    const k = claveImputacion(t);
    const x = m.get(k) ?? { horas: 0, importe: 0 };
    x.horas += Number(t.horas) || 0;
    x.importe = Math.round((x.importe + (Number(t.horas) || 0) * precio(t.persona_id)) * 100) / 100;
    m.set(k, x);
  }
  return m;
}

/** Fijos: si trabajó más que sus horas fijas del mes, se le pagan las de más. */
export const horasExtraFijo = (fijas: number, trabajadas: number) => Math.max(0, Math.round((trabajadas - fijas) * 100) / 100);

/** Número de la factura de liquidación: el año como punto de venta y un número que sigue: "2026-00000052". */
export const numeroLiquidacion = (anio: string, n: number) => `${anio}-${String(n).padStart(8, "0")}`;
/** Proveedor (y subcuenta de BTL) de la factura: «LIQ AYUDANTES TUCUMAN». */
export const proveedorLiquidacion = (clase: Exclude<Clase, "fijos">, sede: Sede) =>
  `LIQ ${clase === "ayudantes" ? "AYUDANTES" : "PROMOTORAS"} ${SEDES.find((s) => s.id === sede)!.factura}`;

/* ----------------------------- Estado de un período ----------------------------- */

export type PersonaPeriodo = {
  id: string;
  nombre: string;
  precio: number;
  /** Horas fichadas (redondeadas) en Connecteam; null si se carga a mano (promotoras). */
  fichadas: number | null;
  /** Fijo: sus horas se reparten igual, pero no se pagan en la semana (van a fin de mes). */
  fijo?: boolean;
  pago: { fecha: string | null; con: string | null; importe: number | null } | null;
};

/** Cuánto falta imputar y pagar en un período, con los totales. */
export function estadoPeriodo(personas: PersonaPeriodo[], trabajos: Trabajo[]) {
  const precio = (id: string) => personas.find((p) => p.id === id)?.precio ?? 0;
  const imp = importesPorPersona(trabajos, precio);
  let faltanImputar = 0;
  let total = 0;
  let pagado = 0;
  const porPersona = personas.map((p) => {
    const x = imp.get(p.id) ?? { horas: 0, importe: 0 };
    const falta = p.fichadas == null ? 0 : Math.round((p.fichadas - x.horas) * 100) / 100;
    if (falta > 0) faltanImputar += falta;
    if (p.fijo) return { ...p, horas: Math.max(x.horas, p.fichadas ?? 0), importe: x.importe, falta, pagado: false };
    const esPagado = !!p.pago?.fecha;
    // Se paga lo que fichó (aunque falte imputar), o lo imputado si se cargó más a mano.
    const aPagar = falta > 0 ? Math.round((x.importe + falta * p.precio) * 100) / 100 : x.importe;
    const importe = esPagado && p.pago?.importe != null ? Number(p.pago.importe) : aPagar;
    total += importe;
    if (esPagado) pagado += importe;
    return { ...p, horas: Math.max(x.horas, p.fichadas ?? 0), importe, falta, pagado: esPagado };
  });
  const redondo = (n: number) => Math.round(n * 100) / 100;
  return { porPersona, faltanImputar: redondo(faltanImputar), total: redondo(total), pagado: redondo(pagado), faltaPagar: redondo(total - pagado) };
}

/** Proveedor (y subcuenta) de Sigma de las horas extras de los fijos de una sede. */
/** Cuenta de Sigma (CMV BTL) de cada proveedor de la liquidación. Las horas extras van a la de ayudantes de su sede. */
export function cuentaLiquidacion(proveedor: string): { codigo: number; subcuenta: number; nombre: string } | null {
  const salta = /SALTA/i.test(proveedor);
  if (/PROMOTORAS/i.test(proveedor)) return salta ? { codigo: 70005, subcuenta: 5, nombre: "HS PROMOTORAS - SALTA" } : { codigo: 70005, subcuenta: 6, nombre: "HS PROMOTORAS - TUCUMAN" };
  if (/AYUDANTES/i.test(proveedor)) return salta ? { codigo: 70005, subcuenta: 1, nombre: "HS AYUDANTES - SALTA" } : { codigo: 70005, subcuenta: 2, nombre: "HS AYUDANTES - TUCUMAN" };
  return null;
}

export const proveedorHorasExtras = (sede: Sede) => `HS EXTRAS AYUDANTES ${SEDES.find((s) => s.id === sede)!.factura}`;

/**
 * Factura de horas extras de los fijos: el total de lo que se les paga de más en el mes, repartido entre
 * lo que imputaron (en proporción a las horas). Sin nada imputado, todo va a Agencia (interno).
 */
export function repartirExtras(total: number, imputado: Map<string, { horas: number }>) {
  const horas = [...imputado.values()].reduce((s, x) => s + x.horas, 0);
  if (total <= 0) return new Map<string, { horas: number; importe: number }>();
  if (horas <= 0) return new Map([["agencia", { horas: 0, importe: Math.round(total * 100) / 100 }]]);
  const res = new Map<string, { horas: number; importe: number }>();
  let resto = Math.round(total * 100);
  const claves = [...imputado.entries()].filter(([, x]) => x.horas > 0);
  claves.forEach(([k, x], i) => {
    const centavos = i === claves.length - 1 ? resto : Math.round((total * 100 * x.horas) / horas);
    resto -= centavos;
    res.set(k, { horas: x.horas, importe: centavos / 100 });
  });
  return res;
}
