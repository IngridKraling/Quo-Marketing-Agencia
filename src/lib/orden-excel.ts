/**
 * Excel de la orden de publicidad, con el mismo formato que la planilla que se usaba:
 * recuadro con los datos de la campaña, un cuadro por mes (uno abajo del otro) con los pases de cada día
 * (sábados y domingos en gris), totales del mes y el total de la campaña.
 *   · Cliente:   precio de venta por segundo → Neto, IVA y Total.
 *   · Proveedor: la orden completa, con el costo por segundo de la radio → Neto, menos la comisión de agencia, IVA y Total.
 */
import { empaquetarXlsx, escapar, letraColumna } from "@/lib/excel";
import { DIAS_SEMANA, calcularMedio, diaSemana, esFinde, mesesDeOrden, type MedioOrden, type Orden } from "@/lib/orden-publicidad";
import { alfabetico } from "@/lib/opciones";
import { redondear } from "@/lib/presupuesto-calc";

export const AGENCIA = { nombre: "Quo Marketing SRL", cuit: "30-71616457-4" };
const IVA = 21;

// Estilos (índice en cellXfs).
const E = {
  normal: 0, texto: 1, textoB: 2, centro: 3, centroB: 4, cab: 5, cabFin: 6, fin: 7, pesos: 8, pesosB: 9, mes: 10,
  cajaMedio: 11, cajaArriba: 12, cajaAbajo: 13, finB: 14,
} as const;
type Estilo = (typeof E)[keyof typeof E];

const STYLES = `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<styleSheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main">
<numFmts count="1"><numFmt numFmtId="164" formatCode="&quot;$ &quot;#,##0.00"/></numFmts>
<fonts count="4">
<font><sz val="10"/><name val="Arial"/></font>
<font><b/><sz val="10"/><name val="Arial"/></font>
<font><b/><sz val="16"/><name val="Arial"/></font>
<font><sz val="9"/><color rgb="FFFFFFFF"/><name val="Arial"/></font>
</fonts>
<fills count="5">
<fill><patternFill patternType="none"/></fill><fill><patternFill patternType="gray125"/></fill>
<fill><patternFill patternType="solid"><fgColor rgb="FF000000"/></patternFill></fill>
<fill><patternFill patternType="solid"><fgColor rgb="FFBFBFBF"/></patternFill></fill>
<fill><patternFill patternType="solid"><fgColor rgb="FFE7E6E6"/></patternFill></fill>
</fills>
<borders count="5">
<border><left/><right/><top/><bottom/><diagonal/></border>
<border><left style="thin"><color rgb="FF000000"/></left><right style="thin"><color rgb="FF000000"/></right><top style="thin"><color rgb="FF000000"/></top><bottom style="thin"><color rgb="FF000000"/></bottom><diagonal/></border>
<border><left style="medium"><color rgb="FF000000"/></left><right style="medium"><color rgb="FF000000"/></right><top/><bottom/><diagonal/></border>
<border><left style="medium"><color rgb="FF000000"/></left><right style="medium"><color rgb="FF000000"/></right><top style="medium"><color rgb="FF000000"/></top><bottom/><diagonal/></border>
<border><left style="medium"><color rgb="FF000000"/></left><right style="medium"><color rgb="FF000000"/></right><top/><bottom style="medium"><color rgb="FF000000"/></bottom><diagonal/></border>
</borders>
<cellStyleXfs count="1"><xf numFmtId="0" fontId="0" fillId="0" borderId="0"/></cellStyleXfs>
<cellXfs count="15">
<xf numFmtId="0" fontId="0" fillId="0" borderId="0" xfId="0"/>
<xf numFmtId="0" fontId="0" fillId="0" borderId="1" xfId="0" applyBorder="1"/>
<xf numFmtId="0" fontId="1" fillId="0" borderId="1" xfId="0" applyFont="1" applyBorder="1"/>
<xf numFmtId="0" fontId="0" fillId="0" borderId="1" xfId="0" applyBorder="1" applyAlignment="1"><alignment horizontal="center" vertical="center"/></xf>
<xf numFmtId="0" fontId="1" fillId="0" borderId="1" xfId="0" applyFont="1" applyBorder="1" applyAlignment="1"><alignment horizontal="center" vertical="center"/></xf>
<xf numFmtId="0" fontId="3" fillId="2" borderId="1" xfId="0" applyFont="1" applyFill="1" applyBorder="1" applyAlignment="1"><alignment horizontal="center" vertical="center" wrapText="1"/></xf>
<xf numFmtId="0" fontId="0" fillId="3" borderId="1" xfId="0" applyFill="1" applyBorder="1" applyAlignment="1"><alignment horizontal="center" vertical="center"/></xf>
<xf numFmtId="0" fontId="0" fillId="4" borderId="1" xfId="0" applyFill="1" applyBorder="1" applyAlignment="1"><alignment horizontal="center" vertical="center"/></xf>
<xf numFmtId="164" fontId="0" fillId="0" borderId="1" xfId="0" applyNumberFormat="1" applyBorder="1"/>
<xf numFmtId="164" fontId="1" fillId="0" borderId="1" xfId="0" applyNumberFormat="1" applyFont="1" applyBorder="1"/>
<xf numFmtId="0" fontId="2" fillId="0" borderId="1" xfId="0" applyFont="1" applyBorder="1" applyAlignment="1"><alignment horizontal="center" vertical="center"/></xf>
<xf numFmtId="0" fontId="0" fillId="0" borderId="2" xfId="0" applyBorder="1"/>
<xf numFmtId="0" fontId="0" fillId="0" borderId="3" xfId="0" applyBorder="1"/>
<xf numFmtId="0" fontId="0" fillId="0" borderId="4" xfId="0" applyBorder="1"/>
<xf numFmtId="0" fontId="1" fillId="4" borderId="1" xfId="0" applyFont="1" applyFill="1" applyBorder="1" applyAlignment="1"><alignment horizontal="center" vertical="center"/></xf>
</cellXfs>
<cellStyles count="1"><cellStyle name="Normal" xfId="0" builtinId="0"/></cellStyles>
</styleSheet>`;

type Celda = { v?: string | number | null; s?: Estilo };

/** Hoja como grilla: filas de celdas, anchos y celdas combinadas. */
class Grilla {
  filas: Celda[][] = [];
  merges: string[] = [];
  fila(celdas: Celda[] = []) {
    this.filas.push(celdas);
    return this.filas.length; // número de fila (1-based)
  }
  /** Combina un rango de la última fila, poniéndole el estilo a todas sus celdas (para que se vean los bordes). */
  combinar(fila: number, desde: number, hasta: number, s?: Estilo) {
    const f = this.filas[fila - 1];
    for (let c = desde; c <= hasta; c++) f[c] = c === desde ? { ...f[c], s: s ?? f[c]?.s } : { s: s ?? f[desde]?.s };
    this.merges.push(`${letraColumna(desde)}${fila}:${letraColumna(hasta)}${fila}`);
  }
  xml(anchos: number[]) {
    const cols = anchos.map((w, i) => `<col min="${i + 1}" max="${i + 1}" width="${w}" customWidth="1"/>`).join("");
    const filas = this.filas
      .map((f, i) => {
        const r = i + 1;
        const celdas = f
          .map((c, j) => {
            if (!c) return "";
            const ref = `${letraColumna(j)}${r}`;
            const s = c.s ?? 0;
            if (c.v == null || c.v === "") return s ? `<c r="${ref}" s="${s}"/>` : "";
            if (typeof c.v === "number") return `<c r="${ref}" s="${s}"><v>${c.v}</v></c>`;
            return `<c r="${ref}" s="${s}" t="inlineStr"><is><t xml:space="preserve">${escapar(c.v)}</t></is></c>`;
          })
          .join("");
        return `<row r="${r}">${celdas}</row>`;
      })
      .join("");
    const merges = this.merges.length ? `<mergeCells count="${this.merges.length}">${this.merges.map((m) => `<mergeCell ref="${m}"/>`).join("")}</mergeCells>` : "";
    return `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<worksheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main">
<sheetPr><pageSetUpPr fitToPage="1"/></sheetPr>
<sheetViews><sheetView workbookViewId="0" showGridLines="0"/></sheetViews>
<cols>${cols}</cols>
<sheetData>${filas}</sheetData>
${merges}
<pageMargins left="0.4" right="0.4" top="0.5" bottom="0.5" header="0.3" footer="0.3"/>
<pageSetup paperSize="9" orientation="landscape" fitToWidth="1" fitToHeight="0"/>
</worksheet>`;
  }
}

// Columnas: A Programa · B Horario · C Durac. · D (separador) · 31 días · Total pases · Total (Seg.) · Precio · Importe
const COL_DIA = 4;
const DIAS_MAX = 31;
const COL_TOTAL_PASES = COL_DIA + DIAS_MAX;
const COL_TOTAL_SEG = COL_TOTAL_PASES + 1;
const COL_PRECIO = COL_TOTAL_SEG + 1;
const COL_IMPORTE = COL_PRECIO + 1;
const ULTIMA = COL_IMPORTE;
const ANCHOS = [24, 12, 9, 2, ...Array(DIAS_MAX).fill(3.6), 8, 9, 12, 15];

export type TipoExcelOrden = "cliente" | "proveedor";

/** Arma el Excel de la orden completa (todas las radios y todos los meses). */
export function crearExcelOrden(o: Orden, tipo: TipoExcelOrden, opciones: { marca: string | null; markupDefault: number }): Uint8Array {
  const medios = o.medios;
  const g = new Grilla();
  const vacia = () => Array.from({ length: ULTIMA + 1 }, () => ({}) as Celda);

  // Recuadro con los datos de la campaña.
  const lineas = [
    "Orden de Publicidad",
    `Campaña: ${o.campana || "—"}`,
    `Marca: ${opciones.marca || "—"}`,
    `Agencia: ${AGENCIA.nombre}`,
    `CUIT: ${AGENCIA.cuit}`,
  ];
  lineas.forEach((t, i) => {
    const s = i === 0 ? E.cajaArriba : i === lineas.length - 1 ? E.cajaAbajo : E.cajaMedio;
    const f = g.fila([{ v: t, s }]);
    g.combinar(f, 0, 2, s);
  });

  const plazas = [...new Set(medios.map((m) => m.plaza.trim() || "Sin provincia"))].sort(alfabetico);
  const precio = (m: MedioOrden, dias: string[]) => {
    const r = calcularMedio(m, o.comisionPct, opciones.markupDefault, dias);
    return { r, precio: tipo === "cliente" ? r.ventaSeg : r.costoSeg, importe: tipo === "cliente" ? r.venta : r.costoBruto };
  };

  let totalCampana = 0;
  for (const mes of mesesDeOrden(o.desde, o.hasta)) {
    g.fila();
    const fm = g.fila([{ v: `${mes.nombre.toUpperCase()} ${mes.clave.slice(0, 4)}`, s: E.mes }]);
    g.combinar(fm, 0, ULTIMA, E.mes);

    // Encabezado negro: día de la semana arriba, número abajo; sábados y domingos en gris.
    const c1 = vacia(), c2 = vacia();
    const etiquetas: [number, string][] = [[0, "Programa"], [1, "Horario"], [2, "Durac. (Seg.)"], [3, ""], [COL_TOTAL_PASES, "Total pases"], [COL_TOTAL_SEG, "Total (Seg.)"], [COL_PRECIO, tipo === "cliente" ? "Precio (Seg.)" : "Costo (Seg.)"], [COL_IMPORTE, tipo === "cliente" ? "Importe" : "Costo"]];
    for (let c = 0; c <= ULTIMA; c++) { c1[c] = { s: E.cab }; c2[c] = { s: E.cab }; }
    for (const [c, t] of etiquetas) { c1[c] = { v: t, s: E.cab }; }
    c2[0] = { v: "Nombre", s: E.cab };
    mes.dias.forEach((d, i) => {
      const s = esFinde(d) ? E.cabFin : E.cab;
      c1[COL_DIA + i] = { v: DIAS_SEMANA[diaSemana(d)], s };
      c2[COL_DIA + i] = { v: Number(d.slice(8, 10)), s };
    });
    g.fila(c1);
    g.fila(c2);

    let totMes = 0, pasesMes = 0, segMes = 0;
    const porDia = mes.dias.map(() => 0);
    for (const plaza of plazas) {
      const fp = vacia().map(() => ({ s: E.texto }) as Celda);
      fp[0] = { v: plaza, s: E.textoB };
      g.fila(fp);
      for (const m of medios.filter((x) => (x.plaza.trim() || "Sin provincia") === plaza)) {
        const { r, precio: p, importe } = precio(m, mes.dias);
        const f = vacia().map(() => ({ s: E.texto }) as Celda);
        f[0] = { v: m.radio || "—", s: E.texto };
        f[1] = { v: m.horario, s: E.texto };
        f[2] = { v: m.duracion ?? "", s: E.centro };
        mes.dias.forEach((d, i) => {
          const v = m.pases[d] ?? 0;
          porDia[i] += v;
          f[COL_DIA + i] = { v: v || "", s: esFinde(d) ? E.fin : E.centro };
        });
        f[COL_TOTAL_PASES] = { v: r.pases, s: E.centro };
        f[COL_TOTAL_SEG] = { v: r.segundos, s: E.centro };
        f[COL_PRECIO] = { v: p, s: E.pesos };
        f[COL_IMPORTE] = { v: importe, s: E.pesos };
        g.fila(f);
        totMes += importe;
        pasesMes += r.pases;
        segMes += r.segundos;
      }
    }
    const ft = vacia().map(() => ({ s: E.texto }) as Celda);
    ft[0] = { v: `Total ${mes.nombre.toLowerCase()}`, s: E.textoB };
    mes.dias.forEach((d, i) => { ft[COL_DIA + i] = { v: porDia[i] || "", s: esFinde(d) ? E.finB : E.centroB }; });
    ft[COL_TOTAL_PASES] = { v: pasesMes, s: E.centroB };
    ft[COL_TOTAL_SEG] = { v: segMes, s: E.centroB };
    ft[COL_IMPORTE] = { v: redondear(totMes), s: E.pesosB };
    g.fila(ft);
    const fn = vacia();
    fn[COL_PRECIO] = { v: "Neto", s: E.textoB };
    fn[COL_IMPORTE] = { v: redondear(totMes), s: E.pesosB };
    g.fila(fn);
    totalCampana += totMes;
  }

  // Total de la campaña.
  g.fila();
  const ftc = g.fila([{ v: "TOTAL DE LA CAMPAÑA", s: E.mes }]);
  g.combinar(ftc, 0, ULTIMA, E.mes);
  const neto = redondear(totalCampana);
  const renglones: [string, number, boolean][] = [];
  if (tipo === "cliente") {
    const iva = redondear((neto * IVA) / 100);
    renglones.push(["Neto", neto, true], [`IVA ${IVA} %`, iva, false], ["Total", redondear(neto + iva), true]);
  } else {
    const com = redondear((neto * (o.comisionPct || 0)) / 100);
    const sub = redondear(neto - com);
    const iva = redondear((sub * IVA) / 100);
    renglones.push(["Neto", neto, true], [`Comisión de agencia (${o.comisionPct || 0} %)`, -com, false], ["Subtotal", sub, true], [`IVA ${IVA} %`, iva, false], ["Total", redondear(sub + iva), true]);
  }
  for (const [t, v, b] of renglones) {
    const f = vacia();
    f[COL_TOTAL_PASES] = { v: t, s: b ? E.textoB : E.texto };
    f[COL_PRECIO] = { s: b ? E.textoB : E.texto };
    f[COL_IMPORTE] = { v, s: b ? E.pesosB : E.pesos };
    const n = g.fila(f);
    g.combinar(n, COL_TOTAL_PASES, COL_PRECIO);
  }

  return empaquetarXlsx("Orden de publicidad", g.xml(ANCHOS), STYLES);
}
