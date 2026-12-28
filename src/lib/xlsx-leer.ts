/**
 * Lector mínimo de planillas .xlsx (el .xlsx es un zip de XML): devuelve cada hoja como una tabla de celdas.
 * Sin librerías grandes; anda igual en el navegador y en el servidor. Las fechas vienen como número de Excel
 * (ver `fechaDeExcel`).
 */
import { strFromU8, unzipSync } from "fflate";

export type Celda = string | number | null;
export type Hoja = { nombre: string; filas: Celda[][] };

const ENTIDADES: Record<string, string> = { amp: "&", lt: "<", gt: ">", quot: '"', apos: "'" };
export const desescapar = (s: string) =>
  s.replace(/&(#x[0-9a-f]+|#\d+|amp|lt|gt|quot|apos);/gi, (_, e: string) =>
    e[0] === "#" ? String.fromCodePoint(e[1] === "x" || e[1] === "X" ? parseInt(e.slice(2), 16) : Number(e.slice(1))) : ENTIDADES[e.toLowerCase()],
  );

/** Todo el texto de los <t> de un pedazo de XML (una celda o un string compartido con formato). */
const textos = (xml: string) => [...xml.matchAll(/<t(?:\s[^>]*)?>([\s\S]*?)<\/t>/g)].map((m) => desescapar(m[1])).join("");

/** "C" → 2, "AA" → 26. */
export function indiceColumna(letras: string): number {
  let n = 0;
  for (const c of letras) n = n * 26 + (c.charCodeAt(0) - 64);
  return n - 1;
}

export function leerXlsx(bytes: Uint8Array): Hoja[] {
  const zip = unzipSync(bytes);
  const archivo = (ruta: string) => (zip[ruta] ? strFromU8(zip[ruta]) : null);
  const libro = archivo("xl/workbook.xml");
  if (!libro) throw new Error("No es una planilla de Excel (.xlsx).");

  const compartidos = [...(archivo("xl/sharedStrings.xml") ?? "").matchAll(/<si>([\s\S]*?)<\/si>/g)].map((m) => textos(m[1]));
  const rels = new Map(
    [...(archivo("xl/_rels/workbook.xml.rels") ?? "").matchAll(/<Relationship\b[^>]*>/g)].map((m) => [
      /Id="([^"]+)"/.exec(m[0])?.[1] ?? "",
      (/Target="([^"]+)"/.exec(m[0])?.[1] ?? "").replace(/^\/?(xl\/)?/, "xl/"),
    ]),
  );

  return [...libro.matchAll(/<sheet\b[^>]*>/g)].map((m) => {
    const nombre = desescapar(/name="([^"]*)"/.exec(m[0])?.[1] ?? "");
    const rid = /r:id="([^"]+)"/.exec(m[0])?.[1] ?? "";
    const xml = archivo(rels.get(rid) ?? "") ?? "";
    const filas: Celda[][] = [];
    for (const f of xml.matchAll(/<row\b([^>]*)>([\s\S]*?)<\/row>/g)) {
      const r = Number(/\br="(\d+)"/.exec(f[1])?.[1] ?? filas.length + 1) - 1;
      const fila: Celda[] = [];
      for (const c of f[2].matchAll(/<c\b([^>]*?)(?:\/>|>([\s\S]*?)<\/c>)/g)) {
        const ref = /\br="([A-Z]+)\d+"/.exec(c[1])?.[1];
        const tipo = /\bt="([^"]+)"/.exec(c[1])?.[1];
        const cuerpo = c[2] ?? "";
        const v = /<v>([\s\S]*?)<\/v>/.exec(cuerpo)?.[1];
        let valor: Celda = null;
        if (tipo === "s") valor = v != null ? (compartidos[Number(v)] ?? null) : null;
        else if (tipo === "inlineStr") valor = textos(cuerpo);
        else if (tipo === "str" || tipo === "e") valor = v != null ? desescapar(v) : null;
        else if (tipo === "b") valor = v === "1" ? "VERDADERO" : "FALSO";
        else if (v != null && v !== "") valor = Number(v);
        const i = ref ? indiceColumna(ref) : fila.length;
        fila[i] = valor === "" ? null : valor;
      }
      filas[r] = Array.from(fila, (x) => x ?? null);
    }
    return { nombre, filas: Array.from(filas, (x) => x ?? []) };
  });
}

/** Número de fecha de Excel → "AAAA-MM-DD". */
export function fechaDeExcel(n: number): string {
  return new Date(Date.UTC(1899, 11, 30) + Math.round(n) * 864e5).toISOString().slice(0, 10);
}
