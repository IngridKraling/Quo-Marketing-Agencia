/**
 * Planilla de Excel (.xlsx) simple: una hoja, encabezado en negrita con filtro y fijo al bajar, y formato de pesos,
 * fechas y porcentajes. Se arma a mano (el .xlsx es un zip de XML) para no sumar una librería grande.
 */
import { strToU8, zipSync } from "fflate";

export type TipoCelda = "texto" | "pesos" | "fecha" | "numero" | "porcentaje";
export type ColumnaExcel<T> = {
  titulo: string;
  valor: (fila: T) => string | number | null | undefined;
  tipo?: TipoCelda;
  /** Ancho en caracteres. */
  ancho?: number;
};

export const escapar = (s: string) =>
  s.replace(/[&<>"]/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" })[c]!).replace(/[\u0000-\u0008\u000b\u000c\u000e-\u001f]/g, "");

/** 0 → A, 25 → Z, 26 → AA. */
export function letraColumna(i: number): string {
  let s = "";
  for (let n = i + 1; n > 0; n = Math.floor((n - 1) / 26)) s = String.fromCharCode(65 + ((n - 1) % 26)) + s;
  return s;
}

/** "2026-11-26" → número de fecha de Excel (días desde 30/12/1899). */
export function fechaExcel(iso: string): number | null {
  const m = /^(\d{4})-(\d{2})-(\d{2})/.exec(iso);
  if (!m) return null;
  return (Date.UTC(Number(m[1]), Number(m[2]) - 1, Number(m[3])) - Date.UTC(1899, 11, 30)) / 864e5;
}

// Índices de estilo (cellXfs) de styles.xml.
const ESTILO: Record<TipoCelda | "titulo", number> = { texto: 0, titulo: 1, pesos: 2, fecha: 3, numero: 4, porcentaje: 5 };

const STYLES = `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<styleSheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main">
<numFmts count="4"><numFmt numFmtId="164" formatCode="&quot;$ &quot;#,##0.00"/><numFmt numFmtId="165" formatCode="dd/mm/yyyy"/><numFmt numFmtId="166" formatCode="#,##0.##"/><numFmt numFmtId="167" formatCode="0.0&quot; %&quot;"/></numFmts>
<fonts count="2"><font><sz val="11"/><name val="Calibri"/></font><font><b/><sz val="11"/><name val="Calibri"/></font></fonts>
<fills count="3"><fill><patternFill patternType="none"/></fill><fill><patternFill patternType="gray125"/></fill><fill><patternFill patternType="solid"><fgColor rgb="FFF4F4F5"/></patternFill></fill></fills>
<borders count="1"><border><left/><right/><top/><bottom/><diagonal/></border></borders>
<cellStyleXfs count="1"><xf numFmtId="0" fontId="0" fillId="0" borderId="0"/></cellStyleXfs>
<cellXfs count="6">
<xf numFmtId="0" fontId="0" fillId="0" borderId="0" xfId="0"/>
<xf numFmtId="0" fontId="1" fillId="2" borderId="0" xfId="0" applyFont="1" applyFill="1"/>
<xf numFmtId="164" fontId="0" fillId="0" borderId="0" xfId="0" applyNumberFormat="1"/>
<xf numFmtId="165" fontId="0" fillId="0" borderId="0" xfId="0" applyNumberFormat="1"/>
<xf numFmtId="166" fontId="0" fillId="0" borderId="0" xfId="0" applyNumberFormat="1"/>
<xf numFmtId="167" fontId="0" fillId="0" borderId="0" xfId="0" applyNumberFormat="1"/>
</cellXfs>
<cellStyles count="1"><cellStyle name="Normal" xfId="0" builtinId="0"/></cellStyles>
</styleSheet>`;

function celda(ref: string, valor: string | number | null | undefined, tipo: TipoCelda, estilo = ESTILO[tipo]): string {
  if (valor == null || valor === "") return "";
  if (tipo === "fecha" && typeof valor === "string") {
    const n = fechaExcel(valor);
    return n == null ? "" : `<c r="${ref}" s="${estilo}"><v>${n}</v></c>`;
  }
  if (tipo !== "texto" && typeof valor === "number" && Number.isFinite(valor)) return `<c r="${ref}" s="${estilo}"><v>${valor}</v></c>`;
  return `<c r="${ref}" s="${tipo === "texto" ? estilo : 0}" t="inlineStr"><is><t xml:space="preserve">${escapar(String(valor))}</t></is></c>`;
}

/** Arma el .xlsx (bytes) con una hoja. */
export function crearXlsx<T>(hoja: string, columnas: ColumnaExcel<T>[], filas: T[]): Uint8Array {
  const ultima = letraColumna(columnas.length - 1);
  const encabezado = `<row r="1">${columnas.map((c, i) => celda(`${letraColumna(i)}1`, c.titulo, "texto", ESTILO.titulo)).join("")}</row>`;
  const cuerpo = filas
    .map((f, n) => `<row r="${n + 2}">${columnas.map((c, i) => celda(`${letraColumna(i)}${n + 2}`, c.valor(f), c.tipo ?? "texto")).join("")}</row>`)
    .join("");
  const anchos = columnas.map((c, i) => `<col min="${i + 1}" max="${i + 1}" width="${c.ancho ?? 14}" customWidth="1"/>`).join("");
  const sheet = `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<worksheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main">
<sheetViews><sheetView workbookViewId="0"><pane ySplit="1" topLeftCell="A2" activePane="bottomLeft" state="frozen"/></sheetView></sheetViews>
<cols>${anchos}</cols>
<sheetData>${encabezado}${cuerpo}</sheetData>
<autoFilter ref="A1:${ultima}${Math.max(filas.length + 1, 1)}"/>
</worksheet>`;
  const nombreHoja = escapar(hoja.replace(/[\\/?*[\]:]/g, " ").slice(0, 31));
  return empaquetarXlsx(
    hoja,
    sheet,
    STYLES,
    `<definedNames><definedName name="_xlnm._FilterDatabase" localSheetId="0" hidden="1">'${nombreHoja.replace(/'/g, "''")}'!$A$1:$${ultima}$${Math.max(filas.length + 1, 1)}</definedName></definedNames>`,
  );
}

/** Arma el .xlsx (zip) con una hoja: su XML, los estilos y (opcional) los nombres definidos del libro. */
export function empaquetarXlsx(hoja: string, sheet: string, styles: string, definedNames = ""): Uint8Array {
  const nombreHoja = escapar(hoja.replace(/[\\/?*[\]:]/g, " ").slice(0, 31));
  const archivos: Record<string, Uint8Array> = {
    "[Content_Types].xml": strToU8(`<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types">
<Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/>
<Default Extension="xml" ContentType="application/xml"/>
<Override PartName="/xl/workbook.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.sheet.main+xml"/>
<Override PartName="/xl/worksheets/sheet1.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.worksheet+xml"/>
<Override PartName="/xl/styles.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.styles+xml"/>
</Types>`),
    "_rels/.rels": strToU8(`<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">
<Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/officeDocument" Target="xl/workbook.xml"/>
</Relationships>`),
    "xl/workbook.xml": strToU8(`<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<workbook xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main" xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships">
<sheets><sheet name="${nombreHoja}" sheetId="1" r:id="rId1"/></sheets>
${definedNames}
</workbook>`),
    "xl/_rels/workbook.xml.rels": strToU8(`<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">
<Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/worksheet" Target="worksheets/sheet1.xml"/>
<Relationship Id="rId2" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/styles" Target="styles.xml"/>
</Relationships>`),
    "xl/styles.xml": strToU8(styles),
    "xl/worksheets/sheet1.xml": strToU8(sheet),
  };
  return zipSync(archivos, { level: 6 });
}

/** Descarga el .xlsx en el navegador. */
export function descargarXlsx<T>(archivo: string, hoja: string, columnas: ColumnaExcel<T>[], filas: T[]) {
  descargarBytes(archivo, crearXlsx(hoja, columnas, filas));
}

/** Descarga los bytes de un .xlsx en el navegador. */
export function descargarBytes(archivo: string, bytes: Uint8Array) {
  const blob = new Blob([bytes as BlobPart], { type: "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet" });
  const url = URL.createObjectURL(blob);
  const a = document.createElement("a");
  a.href = url;
  a.download = archivo.endsWith(".xlsx") ? archivo : `${archivo}.xlsx`;
  document.body.appendChild(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}
