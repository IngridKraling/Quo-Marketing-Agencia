import { describe, expect, it } from "vitest";
import { calcularPanel, gastosDelMes, gastosPorCuenta, movimientos, sumarMeses, ultimosMeses, type PanelFactura, type PanelPpto } from "./panel";

const ppto = (x: Partial<PanelPpto>): PanelPpto => ({
  id: "p",
  codigo: null,
  titulo: "Proyecto",
  cliente: "CCU",
  marca: null,
  areaId: "btl",
  estado: "aprobado",
  venta: 1000,
  contribucion: 300,
  impuestos: 50,
  costoReal: null,
  fechaElaboracion: "2026-11-02",
  aprobadoAt: null,
  fechaEvento: null,
  fechaCertificacion: null,
  fechaEnvio: null,
  ...x,
});
const factura = (x: Partial<PanelFactura>): PanelFactura => ({ presupuestoId: "p", importe: 0, periodo: "", facturada: false, pagada: false, ...x });

describe("meses", () => {
  it("suma y resta meses cruzando el año", () => {
    expect(sumarMeses("2026-01", -1)).toBe("2025-12");
    expect(sumarMeses("2026-11", 2)).toBe("2027-01");
    expect(ultimosMeses("2026-02", 3)).toEqual(["2025-12", "2026-01", "2026-02"]);
  });
});

describe("movimientos según la base", () => {
  const a = ppto({ id: "a", aprobadoAt: "2026-10-30", fechaEvento: "2026-11-15" });
  const t = ppto({ id: "t", areaId: "tm", aprobadoAt: "2026-11-03", fechaCertificacion: "2026-12-01" });
  const enviado = ppto({ id: "e", estado: "enviado", fechaEvento: "2026-11-20" });
  const fs = [factura({ presupuestoId: "a", importe: 400, periodo: "2026-11", facturada: true }), factura({ presupuestoId: "a", importe: 600, periodo: "2026-12" })];

  it("facturación: solo lo que tiene FC N°, por período", () => {
    expect(movimientos([a, t], fs, "fac").map((m) => [m.mes, m.monto])).toEqual([["2026-11", 400]]);
  });
  it("aprobación: la venta por fecha de aprobación", () => {
    expect(movimientos([a, t, enviado], fs, "apr").map((m) => [m.p.id, m.mes])).toEqual([["a", "2026-10"], ["t", "2026-11"]]);
  });
  it("ejecución: fecha del evento o, en Trade, la de certificación; los no aprobados no cuentan", () => {
    expect(movimientos([a, t, enviado], fs, "eje").map((m) => [m.p.id, m.mes])).toEqual([["a", "2026-11"], ["t", "2026-12"]]);
  });
});

describe("calcularPanel", () => {
  const pptos = [
    ppto({ id: "a", aprobadoAt: "2026-11-05", venta: 1000, contribucion: 300, costoReal: 600, impuestos: 50 }),
    ppto({ id: "b", cliente: "ARCA", aprobadoAt: "2026-11-20", venta: 3000, contribucion: 600 }),
    ppto({ id: "c", aprobadoAt: "2026-10-10", venta: 2000, contribucion: 500 }),
    ppto({ id: "e1", estado: "enviado", fechaEnvio: "2026-11-20", venta: 500 }),
    ppto({ id: "e2", estado: "enviado", fechaEnvio: "2026-11-29", venta: 700 }),
    ppto({ id: "r", estado: "rechazado" }),
    ppto({ id: "x", estado: "cancelado" }),
  ];
  const facturas = [
    factura({ presupuestoId: "a", importe: 1000, periodo: "2026-11", facturada: true }),
    factura({ presupuestoId: "b", importe: 3000 }),
    factura({ presupuestoId: "c", importe: 2000, periodo: "2026-10", facturada: true, pagada: true }),
    factura({ presupuestoId: "x", importe: 999 }),
  ];
  const panel = calcularPanel(pptos, facturas, "apr", "2026-11", "2026-12-01");

  it("vendido en el mes, mes anterior y variación", () => {
    expect(panel.venta).toBe(4000);
    expect(panel.ventaAnterior).toBe(2000);
    expect(panel.variacionPct).toBe(100);
    expect(panel.cantidad).toBe(2);
  });
  it("margen del mes ponderado y margen real (sin costo real cuenta el presupuestado)", () => {
    expect(panel.margenPct).toBe(22.5); // (300 + 600) / 4000
    expect(panel.margenRealPct).toBe(23.75); // ((1000 - 600 - 50) + 600) / 4000
    expect(panel.contribucionReal).toBe(950);
    expect(panel.costoReal).toBe(2950); // 600 + (3000 - 600 - 50)
    expect(panel.porPresupuesto.map((x) => [x.p.id, x.margenPct, x.margenPptoPct])).toEqual([["b", 20, 20], ["a", 35, 30]]);
    expect(panel.porCliente.find((c) => c.cliente === "ARCA")?.contribucion).toBe(600);
  });
  it("pendiente de facturar sin anulados y facturado sin cobrar", () => {
    expect(panel.aFacturar).toBe(3000);
    expect(panel.aCobrar).toBe(1000);
  });
  it("enviados sin respuesta a partir de 7 días", () => {
    expect(panel.enviados.map((e) => [e.p.id, e.dias])).toEqual([["e1", 11], ["e2", 2]]);
    expect(panel.sinRespuesta).toBe(1);
    expect(panel.sinRespuestaVenta).toBe(500);
  });
  it("tasa de aprobación sobre los ya decididos", () => {
    expect(panel.tasa).toEqual({ aprobados: 3, total: 5, pct: 60 });
  });
  it("por cliente y serie de 12 meses", () => {
    expect(panel.porCliente.map((c) => [c.cliente, c.venta, c.aFacturar, c.aCobrar])).toEqual([["ARCA", 3000, 3000, 0], ["CCU", 1000, 0, 1000]]);
    expect(panel.serie).toHaveLength(11); // de Ene 26 (primer mes con datos) a Nov 26
    expect(panel.serie.at(-1)).toEqual({ mes: "2026-11", monto: 4000, contribucion: 950 });
  });
});

describe("lo real cuando se factura en partes y gastos de Agencia", () => {
  it("cada parte facturada lleva su parte del costo real", () => {
    const p = ppto({ id: "a", venta: 1000, contribucion: 300, impuestos: 50, costoReal: 700, costoSinFactura: 200 });
    const fs = [
      factura({ presupuestoId: "a", importe: 400, periodo: "2026-11", facturada: true }),
      factura({ presupuestoId: "a", importe: 600, periodo: "2026-12", facturada: true }),
    ];
    const nov = calcularPanel([p], fs, "fac", "2026-11", "2026-12-01");
    expect(nov.costoReal).toBe(280);
    expect(nov.contribucionReal).toBe(100); // 400 - 280 - 20
    expect(nov.sinFactura).toBe(80);
    expect(nov.serie.at(-1)).toEqual({ mes: "2026-11", monto: 400, contribucion: 100 });
  });
  it("suma los gastos generales por mes y por cuenta", () => {
    const g = [
      { mes: "2026-11", cuenta: "1 BIDONES", neto: 18000 },
      { mes: "2026-12", cuenta: "1 BIDONES", neto: 21000 },
      { mes: "2026-12", cuenta: "11 SERVICIOS AGENCIA", neto: 560000 },
      { mes: "2026-09", cuenta: "1 BIDONES", neto: 5 },
    ];
    expect(gastosDelMes(g, "2026-12")).toBe(581000);
    expect(gastosPorCuenta(g, ["2026-11", "2026-12"])).toEqual([
      { cuenta: "11 SERVICIOS AGENCIA", valores: [0, 560000], total: 560000 },
      { cuenta: "1 BIDONES", valores: [18000, 21000], total: 39000 },
    ]);
  });
});
