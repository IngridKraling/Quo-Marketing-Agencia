import { describe, expect, it } from "vitest";
import { asociarPorOc, detalleFactura, cobradasEnSigma, libresSigma, mencionaOc, numeroDeFc, sugerirFc, textoFc, type FacturaVentaSigma } from "./ventas";

const fs = (x: Partial<FacturaVentaSigma>): FacturaVentaSigma => ({
  id: 1, fecha: "2026-12-10", comprobanteCodigo: "FA5", comprobanteNumero: "00001384", comprobanteTipo: "F", letra: "A", empresa: "0001",
  puntoVenta: 1, clienteId: "007007", subtotal: 1000, totalComprobante: 1210, estado: "impaga", ...x,
});

describe("cruce con Sigma", () => {
  it("escribe y lee el FC N°", () => {
    expect(textoFc(fs({}))).toBe("FA A 0001-00001384");
    expect(textoFc(fs({ comprobanteCodigo: "FAC5" }))).toBe("FAC A 0001-00001384");
    expect(numeroDeFc("FA A 0001-00001384")).toBe(1384);
    expect(numeroDeFc("1384")).toBe(1384);
    expect(numeroDeFc("")).toBeNull();
  });
  it("sugiere por cliente y neto, sin repetir las ya anotadas ni las de otro negocio", () => {
    const facturas = [
      fs({ id: 1 }),
      fs({ id: 2, comprobanteNumero: "1390", subtotal: 1000.5 }),
      fs({ id: 3, comprobanteNumero: "1391", subtotal: 2000 }),
      fs({ id: 4, comprobanteCodigo: "FA9", comprobanteNumero: "50" }),
      fs({ id: 5, comprobanteNumero: "1392", estado: "anulada" }),
    ];
    const filas = [
      { id: "a", clienteSigma: "7007", importe: 1000, fc: null, pagada: false },
      { id: "b", clienteSigma: "007007", importe: 500, fc: "FA A 0001-00001384", pagada: false },
    ];
    const r = sugerirFc(filas, facturas);
    expect(r.a.map((s) => s.sigmaId)).toEqual([2]);
    expect(r.b).toBeUndefined();
  });
  it("marca cobradas las pagadas en Sigma", () => {
    const filas = [
      { id: "a", clienteSigma: "007007", importe: 1000, fc: "FA A 0001-00001384", pagada: false },
      { id: "b", clienteSigma: "007007", importe: 1000, fc: "FA A 0001-00001385", pagada: false },
    ];
    const facturas = [fs({ id: 1, estado: "pagada" }), fs({ id: 2, comprobanteNumero: "1385" })];
    expect(cobradasEnSigma(filas, facturas, new Map([[1, "2026-12-20"]]))).toEqual([{ id: "a", fecha: "2026-12-20" }]);
  });
  it("un cliente de la agencia con varias razones sociales reconoce las facturas de todas", () => {
    const filas = [{ id: "a", clienteSigma: ["001086", "8002"], importe: 1000, fc: null, pagada: false }];
    const r = sugerirFc(filas, [fs({ id: 1, clienteId: "008002" }), fs({ id: 2, comprobanteNumero: "1390", clienteId: "007006" })]);
    expect(r.a?.map((x) => x.sigmaId)).toEqual([1]);
  });
  it("acepta diferencias chicas de redondeo en el neto", () => {
    const filas = [{ id: "a", clienteSigma: "7007", importe: 1256560, fc: null, pagada: false }];
    const r = sugerirFc(filas, [fs({ id: 9, comprobanteNumero: "1396", subtotal: 1256569 }), fs({ id: 10, comprobanteNumero: "1397", subtotal: 1270000 })]);
    expect(r.a?.map((x) => x.sigmaId)).toEqual([9]);
  });
  it("libres: las FC de Sigma que no están en ninguna fila", () => {
    const filas = [
      { id: "a", clienteSigma: "7007", importe: 1000, fc: "FA A 0001-00001390", pagada: false },
      { id: "b", clienteSigma: "9999", importe: 1000, fc: "FA A 0001-00001391", pagada: false },
      { id: "c", clienteSigma: "7007", importe: 500, fc: null, pagada: false },
    ];
    const r = libresSigma(filas, [
      fs({ id: 1, comprobanteNumero: "1390" }),
      fs({ id: 2, comprobanteNumero: "1391" }), // anotada en una fila de otro cliente, con el mismo texto
      fs({ id: 3, comprobanteNumero: "1392", estado: "pagada" }),
      fs({ id: 4, comprobanteNumero: "1393", estado: "anulada" }),
    ]);
    expect(r.map((x) => [x.sigmaId, x.pagada])).toEqual([[3, true]]);
  });
  it("OC en la observación de Sigma", () => {
    expect(mencionaOc("OC 4500-123456 campaña verano", "4500123456")).toBe(true);
    expect(mencionaOc("OC 45001234567", "4500123456")).toBe(false);
    expect(mencionaOc("OC 12", "12")).toBe(false);
    const filas = [
      { id: "a", clienteSigma: "9999", importe: 5, fc: null, pagada: false, oc: "4500123456" },
      { id: "b", clienteSigma: "7007", importe: 5, fc: null, pagada: false, oc: "777777" },
      { id: "c", clienteSigma: "7007", importe: 5, fc: null, pagada: false, oc: "777777" }, // OC dividida: no se asocia sola
    ];
    const facturas = [fs({ id: 1, comprobanteNumero: "1400", observacion: "OC 4500123456" }), fs({ id: 2, comprobanteNumero: "1401", observacion: "OC 777777" })];
    expect(asociarPorOc(filas, facturas)).toEqual([{ id: "a", fc: "FA A 0001-00001400", fecha: facturas[0].fecha }]);
    expect(sugerirFc(filas, facturas).b?.[0]).toMatchObject({ sigmaId: 2, porOc: true });
  });
  it("detalle: artículos y observación", () => {
    const art = new Map([["BTL1", "ACTIVACIONES"], ["FEE", "FEE MENSUAL AGENCIA"]]);
    expect(detalleFactura({ items: [{ articuloId: "BTL1 " }, { articuloId: "FEE" }, { articuloId: "BTL1" }], observacion: "OC 4500123456" }, art)).toBe("ACTIVACIONES · FEE MENSUAL AGENCIA — OC 4500123456");
    expect(detalleFactura({ items: null, observacion: null }, art)).toBe("");
  });
});
