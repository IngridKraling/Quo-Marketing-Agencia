/**
 * Documento para el cliente (formato carta, como los presupuestos de siempre). Funciones puras: arman el texto y el
 * HTML inicial que después se edita en Vista cliente.
 */
import { usaHoras } from "@/lib/lineas";

const DIAS = ["Domingo", "Lunes", "Martes", "Miércoles", "Jueves", "Viernes", "Sábado"];
const MESES = ["Enero", "Febrero", "Marzo", "Abril", "Mayo", "Junio", "Julio", "Agosto", "Septiembre", "Octubre", "Noviembre", "Diciembre"];

const partes = (iso: string) => {
  const [a, m, d] = iso.slice(0, 10).split("-").map(Number);
  return { a, m, d, dia: new Date(Date.UTC(a, m - 1, d)).getUTCDay() };
};

/** "Lunes 19 de Octubre de 2026". */
export function fechaLarga(iso: string): string {
  const { a, m, d, dia } = partes(iso);
  return `${DIAS[dia]} ${d} de ${MESES[m - 1]} de ${a}`;
}

/** Un día o un rango, escrito como en la carta: "23, 24 y 25 de Octubre de 2026", "Del 5 al 30 de Octubre de 2026"… */
export function textoFechas(desde: string | null | undefined, hasta?: string | null): string | null {
  if (!desde) return null;
  if (!hasta || hasta.slice(0, 10) <= desde.slice(0, 10)) return fechaLarga(desde);
  const x = partes(desde);
  const y = partes(hasta);
  if (x.a === y.a && x.m === y.m) {
    const n = y.d - x.d + 1;
    if (n <= 4) {
      const dias = Array.from({ length: n }, (_, i) => x.d + i);
      return `${dias.slice(0, -1).join(", ")} y ${dias.at(-1)} de ${MESES[x.m - 1]} de ${x.a}`;
    }
    return `Del ${x.d} al ${y.d} de ${MESES[x.m - 1]} de ${x.a}`;
  }
  if (x.a === y.a) return `Del ${x.d} de ${MESES[x.m - 1]} al ${y.d} de ${MESES[y.m - 1]} de ${x.a}`;
  return `Del ${x.d} de ${MESES[x.m - 1]} de ${x.a} al ${y.d} de ${MESES[y.m - 1]} de ${y.a}`;
}

const UNIDADES = ["", "uno", "dos", "tres", "cuatro", "cinco", "seis", "siete", "ocho", "nueve", "diez", "once", "doce", "trece", "catorce", "quince",
  "dieciséis", "diecisiete", "dieciocho", "diecinueve", "veinte", "veintiuno", "veintidós", "veintitrés", "veinticuatro", "veinticinco", "veintiséis",
  "veintisiete", "veintiocho", "veintinueve"];
const DECENAS = ["", "", "", "treinta", "cuarenta", "cincuenta", "sesenta", "setenta", "ochenta", "noventa"];
const CENTENAS = ["", "ciento", "doscientos", "trescientos", "cuatrocientos", "quinientos", "seiscientos", "setecientos", "ochocientos", "novecientos"];

function menosDeMil(n: number): string {
  if (n === 100) return "cien";
  const c = Math.floor(n / 100);
  const r = n % 100;
  const resto = r < 30 ? UNIDADES[r] : DECENAS[Math.floor(r / 10)] + (r % 10 ? ` y ${UNIDADES[r % 10]}` : "");
  return [CENTENAS[c], resto].filter(Boolean).join(" ");
}

/** "uno" → "un" al final de un grupo que va antes de "mil"/"millones" (veintiuno → veintiún). */
const apocope = (s: string) => s.replace(/veintiuno$/, "veintiún").replace(/uno$/, "un");

/** Número entero en letras: 6057320 → "seis millones cincuenta y siete mil trescientos veinte". */
export function numeroEnLetras(n: number): string {
  n = Math.floor(Math.abs(n));
  if (n === 0) return "cero";
  const millones = Math.floor(n / 1_000_000);
  const miles = Math.floor((n % 1_000_000) / 1000);
  const resto = n % 1000;
  const out: string[] = [];
  if (millones) out.push(millones === 1 ? "un millón" : `${apocope(numeroEnLetras(millones))} millones`);
  if (miles) out.push(miles === 1 ? "mil" : `${apocope(menosDeMil(miles))} mil`);
  if (resto) out.push(menosDeMil(resto));
  return out.join(" ");
}

/** "$1.632.320" (con centavos solo si los tiene). */
export function plata(n: number): string {
  const r = Math.round(n * 100) / 100;
  return "$" + r.toLocaleString("es-AR", { minimumFractionDigits: Number.isInteger(r) ? 0 : 2, maximumFractionDigits: 2 });
}

/** "$6.057.320 (pesos seis millones cincuenta y siete mil trescientos veinte)". */
export function plataEnLetras(n: number): string {
  const r = Math.round(n * 100) / 100;
  const cent = Math.round((r - Math.floor(r)) * 100);
  return `${plata(r)} (pesos ${numeroEnLetras(r)}${cent ? ` con ${String(cent).padStart(2, "0")}/100` : ""})`;
}

const num = (n: number) => n.toLocaleString("es-AR", { maximumFractionDigits: 2 });

/** Plural simple de la primera palabra ("Promotora 18-25" → "Promotoras 18-25"). Siglas y palabras con s quedan igual. */
function pluralPrimera(texto: string): string {
  const [primera, ...resto] = texto.split(" ");
  if (!primera || /s$/i.test(primera) || primera === primera.toUpperCase() || !/[a-záéíóúñ]$/i.test(primera)) return texto;
  const plural = /[aeiouáéó]$/i.test(primera) ? `${primera}s` : `${primera}es`;
  return [plural, ...resto].join(" ");
}

export type LineaDoc = {
  concepto: string;
  /** "Cómo lo ve el cliente" del catálogo (si tiene). */
  textoCliente?: string | null;
  cantidad?: number | null;
  dias?: number | null;
  horas?: number | null;
  unidad?: string | null;
  /** En metros (rubros por medida). */
  base?: number | null;
  altura?: number | null;
};

/** Una viñeta: "2 Promotoras con uniforme de la marca, durante 3 días, 8 hs." */
export function vineta(l: LineaDoc): string {
  const propio = l.textoCliente?.trim();
  let texto = propio || l.concepto.trim();
  const cant = Number(l.cantidad ?? 0);
  if (cant > 1) texto = `${num(cant)} ${propio ? texto : pluralPrimera(texto)}`;
  const extra: string[] = [];
  if (l.base && l.altura) extra.push(`medida ${num(l.base * 100)} × ${num(l.altura * 100)} cm`);
  const horas = usaHoras(l.unidad) && Number(l.horas ?? 0) > 0 ? Number(l.horas) : null;
  const dias = Number(l.dias ?? 0);
  if (dias > 1) extra.push(`${horas ? "durante" : "por"} ${num(dias)} días`);
  if (horas) extra.push(`${num(horas)} hs`);
  return [texto.replace(/[.\s]+$/, ""), ...extra].join(", ") + ".";
}

export type DatosDoc = {
  fechaElaboracion: string;
  /** La marca; si no hay, el cliente. */
  cliente: string | null;
  titulo: string;
  fechaEvento: string | null;
  fechaEventoHasta?: string | null;
  lugar?: string | null;
  rubros: { nombre: string; total: number; lineas: LineaDoc[] }[];
  total: number;
};

const esc = (s: string) => s.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");

/** El cuerpo de la carta en HTML (lo que después se edita). El encabezado con el logo va aparte, fijo. */
export function htmlDocumento(d: DatosDoc): string {
  const fechas = textoFechas(d.fechaEvento, d.fechaEventoHasta);
  const datosEvento = [fechas && `<b>Fecha:</b> ${esc(fechas)}.`, d.lugar?.trim() && `<b>Lugar:</b> ${esc(d.lugar.trim().replace(/\.$/, ""))}.`].filter(Boolean);
  return [
    `<p style="text-align: right; font-family: Georgia, serif;">Yerba Buena – Tucumán – Argentina<br>${esc(fechaLarga(d.fechaElaboracion))}</p>`,
    `<p style="text-indent: 48px;">La siguiente propuesta fue desarrollada según lo solicitado por el cliente${d.cliente ? ` ${esc(d.cliente)}` : ""}, para desarrollar ${esc(d.titulo)}:</p>`,
    datosEvento.length ? `<p>${datosEvento.join("<br>")}</p>` : "",
    `<p>La misma incluye:</p>`,
    ...d.rubros.map(
      (r) =>
        `<p style="margin-left: 28px;"><b>- ${esc(r.nombre)}:</b></p>` +
        `<ul style="margin-left: 28px;">${r.lineas.map((l) => `<li>${esc(vineta(l))}</li>`).join("")}</ul>` +
        `<p style="margin-left: 56px;"><b>Cotización: ${plata(r.total)} + IVA.</b></p>`,
    ),
    `<p><b>Cotización total: ${esc(plataEnLetras(d.total))} + IVA.</b></p>`,
    `<p>Esperando que la presente se ajuste a sus necesidades.<br>Los saludamos atte.</p>`,
    `<p style="text-align: right;">Quo Marketing.</p>`,
  ].filter(Boolean).join("\n");
}

/** Huella de los números: si cambia, el documento guardado quedó viejo. */
export function firmaDocumento(d: DatosDoc): string {
  return JSON.stringify([Math.round(d.total * 100), d.rubros.map((r) => [r.nombre, Math.round(r.total * 100), r.lineas.length]), d.fechaEvento, d.fechaEventoHasta ?? null, d.lugar ?? null, d.titulo]);
}
