import { describe, expect, it } from "vitest";
import { strFromU8, unzipSync } from "fflate";
import { crearXlsx, fechaExcel, letraColumna } from "./excel";

describe("excel", () => {
  it("letras de columna", () => {
    expect([0, 25, 26, 27, 701].map(letraColumna)).toEqual(["A", "Z", "AA", "AB", "ZZ"]);
  });
  it("fechas como número de Excel", () => {
    expect(fechaExcel("1900-01-01")).toBe(2);
    expect(fechaExcel("2026-11-26")).toBe(46352);
    expect(fechaExcel("")).toBeNull();
  });
  it("arma la hoja con encabezado, textos escapados, pesos y fechas", () => {
    const filas = [{ id: "BTL-CCU-001", titulo: "Festival <Limón> & más", venta: 794080.5, fecha: "2026-11-26" }, { id: "X", titulo: "", venta: null, fecha: null }];
    const bytes = crearXlsx("Presupuestos", [
      { titulo: "ID", valor: (f: (typeof filas)[number]) => f.id },
      { titulo: "Proyecto", valor: (f) => f.titulo },
      { titulo: "Venta", valor: (f) => f.venta, tipo: "pesos" },
      { titulo: "Fecha", valor: (f) => f.fecha, tipo: "fecha" },
    ], filas);
    const zip = unzipSync(bytes);
    expect(Object.keys(zip).sort()).toEqual(["[Content_Types].xml", "_rels/.rels", "xl/_rels/workbook.xml.rels", "xl/styles.xml", "xl/workbook.xml", "xl/worksheets/sheet1.xml"]);
    const hoja = strFromU8(zip["xl/worksheets/sheet1.xml"]);
    expect(hoja).toContain('<c r="A1" s="1" t="inlineStr"><is><t xml:space="preserve">ID</t></is></c>');
    expect(hoja).toContain("Festival &lt;Limón&gt; &amp; más");
    expect(hoja).toContain('<c r="C2" s="2"><v>794080.5</v></c>');
    expect(hoja).toContain('<c r="D2" s="3"><v>46352</v></c>');
    expect(hoja).not.toContain('r="C3"'); // vacío: sin celda
    expect(hoja).toContain('<autoFilter ref="A1:D3"/>');
  });
});
