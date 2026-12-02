import { describe, expect, it } from "vitest";
import type { PanelFactura, PanelPpto } from "./panel";
import { calcularPanel2 } from "./panel2";

const ppto = (x: Partial<PanelPpto>): PanelPpto => ({
  id: "p", codigo: null, titulo: "T", cliente: "CCU", marca: "Norte", areaId: "btl", estado: "aprobado",
  venta: 1000, contribucion: 300, impuestos: 50, costoReal: null, fechaElaboracion: "2026-11-02",
  aprobadoAt: "2026-11-10", fechaEvento: null, fechaCertificacion: null, fechaEnvio: "2026-11-05", ...x,
});
const fac = (x: Partial<PanelFactura>): PanelFactura => ({ presupuestoId: "p", importe: 1000, periodo: "", facturada: false, pagada: false, ...x });

describe("calcularPanel2", () => {
  const pptos = [
    ppto({ id: "a", venta: 1000, contribucion: 300, fechaEnvio: "2026-11-01", aprobadoAt: "2026-11-05",
      rubros: [{ nombre: "Personal", venta: 600, contribucion: 250 }, { nombre: "Gráfica", venta: 400, contribucion: 50 }],
      proveedores: [{ nombre: "Publisite", costo: 300 }, { nombre: "Quo", costo: 100 }] }),
    ppto({ id: "b", cliente: "ARCA", marca: "Powerade", venta: 3000, contribucion: 600, fechaEnvio: "2026-11-10", aprobadoAt: "2026-11-20",
      rubros: [{ nombre: "Gráfica", venta: 3000, contribucion: 600 }], proveedores: [{ nombre: "Publisite", costo: 2000 }] }),
    ppto({ id: "c", estado: "rechazado", aprobadoAt: null }),
    ppto({ id: "d", estado: "enviado", aprobadoAt: null }),
    ppto({ id: "e", estado: "borrador", aprobadoAt: null, fechaEnvio: null }),
    ppto({ id: "viejo", aprobadoAt: "2026-05-01", fechaElaboracion: "2026-04-20" }),
  ];
  const facturas = [
    fac({ presupuestoId: "a", facturada: true, pagada: true, fechaFc: "2026-11-15", fechaCobro: "2026-12-15" }),
    fac({ presupuestoId: "b", facturada: true, fechaFc: "2026-11-30" }),
  ];
  const r = calcularPanel2(pptos, facturas, "2026-11");

  it("tiempos: ticket, días para aprobar, facturar y cobrar", () => {
    expect(r.tiempos.ticketPromedio).toBe(2000);
    expect(r.tiempos.diasAprobar).toBe(7); // (4 + 10) / 2
    expect(r.tiempos.diasFacturar).toBe(10); // (10 + 10) / 2
    expect(r.tiempos.diasCobrar).toBeNull(); // el cobro fue en diciembre, fuera de la ventana
    expect(calcularPanel2(pptos, facturas, "2026-12").tiempos.diasCobrar).toBe(30);
  });
  it("ranking de clientes con margen, cobranza y marcas", () => {
    expect(r.ranking.map((c) => [c.nombre, c.venta, c.margenPct, c.cobraEn])).toEqual([["ARCA", 3000, 20, null], ["CCU", 1000, 30, 30]]);
    expect(r.ranking[1].marcas.map((m) => m.nombre)).toEqual(["Norte"]);
  });
  it("embudo de los elaborados en los 3 meses", () => {
    expect(r.embudo).toEqual({ elaborados: 5, enviados: 4, aprobados: 2, facturados: 2, cobrados: 1, rechazados: 1, cancelados: 0, sinRespuesta: 1 });
  });
  it("margen por rubro y proveedores del mes", () => {
    expect(r.porRubro.map((x) => [x.nombre, x.venta, x.margenPct])).toEqual([["Gráfica", 3400, 19.12], ["Personal", 600, 41.67]]);
    expect(r.porProveedor).toEqual([{ nombre: "Publisite", costo: 2300, presupuestos: 2 }, { nombre: "Quo", costo: 100, presupuestos: 1 }]);
  });
});
