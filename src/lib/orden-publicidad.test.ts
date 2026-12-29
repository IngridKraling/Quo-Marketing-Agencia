import { describe, expect, it } from "vitest";
import { aplicarPatron, calcularMedio, copiarMes, medioVacio, gruposDeOrden, lineaDeOrden, mesesDeOrden, restoDelTope, resumenPorMes, totalesOrden, type MedioOrden, type Orden } from "./orden-publicidad";

const medio = (x: Partial<MedioOrden>): MedioOrden => ({
  id: "m", plaza: "Santiago", proveedor: "Grupo Norte", radio: "LA 100", horario: "Rotativos", duracion: 17, costoSeg: 175,
  markup: null, ventaSegManual: null, pases: {}, ...x,
});

describe("orden de publicidad", () => {
  it("meses de la campaña con sus días", () => {
    const m = mesesDeOrden("2026-09-14", "2026-10-02");
    expect(m.map((x) => [x.clave, x.nombre, x.dias.length, x.dias[0]])).toEqual([["2026-09", "Septiembre", 17, "2026-09-14"], ["2026-10", "Octubre", 2, "2026-10-01"]]);
    expect(mesesDeOrden("2026-10-01", "2026-09-01")).toEqual([]);
  });

  it("patrón L a V y copiar al mes siguiente", () => {
    const [sep, oct] = mesesDeOrden("2026-09-14", "2026-10-31");
    const m = aplicarPatron(medio({}), sep.dias, 3, null, null);
    expect(Object.keys(m.pases).length).toBe(13); // del 14 al 30 de septiembre hay 13 días hábiles
    expect(m.pases["2026-09-19"]).toBeUndefined(); // sábado
    const c = copiarMes(m, sep.dias, oct.dias);
    expect(Object.keys(c.pases).filter((d) => d.startsWith("2026-10")).length).toBe(22);
  });

  it("costo real con la comisión, venta con markup y precio a mano", () => {
    const [sep] = mesesDeOrden("2026-09-14", "2026-09-30");
    const m = aplicarPatron(medio({}), sep.dias, 3, null, null);
    const r = calcularMedio(m, 15, 1.4, sep.dias);
    expect([r.pases, r.segundos, r.costoSegReal, r.ventaSeg]).toEqual([39, 663, 148.75, 208.25]);
    expect([r.costoBruto, r.costoReal, r.venta]).toEqual([116025, 98621.25, 138069.75]);
    const manual = calcularMedio({ ...m, ventaSegManual: 210 }, 15, 1.4, sep.dias);
    expect([manual.ventaSeg, manual.markup, manual.manual, manual.venta]).toEqual([210, 1.41, true, 139230]);
  });

  it("totales y línea del presupuesto (la venta exacta queda como markup de la línea)", () => {
    const [sep] = mesesDeOrden("2026-09-14", "2026-09-30");
    const o: Orden = {
      campana: "Sep 2026", desde: "2026-09-14", hasta: "2026-09-30", comisionPct: 15,
      medios: [aplicarPatron(medio({ id: "a" }), sep.dias, 3, null, null), aplicarPatron(medio({ id: "b", radio: "MUJER", markup: 1.5 }), sep.dias, 2, null, null)],
    };
    const t = totalesOrden(o, 1.4);
    expect([t.pases, t.costoBruto, t.comision, t.costoReal]).toEqual([65, 193375, 29006.25, 164368.75]);
    const l = lineaDeOrden(o, 1.4);
    expect(l.concepto).toBe("Orden de publicidad · Sep 2026");
    expect(l.proveedor).toBe("Grupo Norte");
    expect(l.cotizacion_total).toBe(164368.75);
    expect(Math.round(l.cotizacion_total * l.markup! * 100) / 100).toBe(t.venta);
  });

  it("agrupa por provincia y proveedor, aunque las emisoras estén salteadas", () => {
    const g = gruposDeOrden([
      medio({ id: "a", radio: "LA 100" }),
      medio({ id: "b", proveedor: "Panorama", radio: "MITRE" }),
      medio({ id: "c", proveedor: " Grupo Norte ", radio: "MUJER" }),
      medio({ id: "d", plaza: "Tucumán", proveedor: null, radio: "X" }),
    ]);
    expect(g.map((p) => [p.plaza, p.proveedores.map((x) => [x.proveedor, x.medios.map((m) => m.id)])])).toEqual([
      ["Santiago", [["Grupo Norte", ["a", "c"]], ["Panorama", ["b"]]]],
      ["Tucumán", [["", ["d"]]]],
    ]);
  });

  it("resumen por mes y tope del cliente", () => {
    const o: Orden = {
      campana: "", desde: "2026-09-29", hasta: "2026-10-01", comisionPct: 0, tope: 10000,
      medios: [medio({ costoSeg: 100, duracion: 10, pases: { "2026-09-29": 2, "2026-10-01": 1 } })],
    };
    const r = resumenPorMes(o, 2);
    expect(r.meses.map((m) => m.clave)).toEqual(["2026-09", "2026-10"]);
    expect(r.filas[0].meses).toEqual([{ pases: 2, venta: 4000 }, { pases: 1, venta: 2000 }]);
    expect(r.totalMes).toEqual([{ pases: 2, venta: 4000 }, { pases: 1, venta: 2000 }]);
    expect(restoDelTope(o, 6000)).toBe(4000);
    expect(restoDelTope(o, 12000)).toBe(-2000);
    expect(restoDelTope({ ...o, tope: null }, 6000)).toBeNull();
  });
});

describe("costo como el Excel", () => {
  it("la comisión se descuenta sobre el total, sin redondear el costo por segundo", () => {
    const dias = Array.from({ length: 12 }, (_, i) => `2026-09-${String(i + 1).padStart(2, "0")}`);
    const m = { ...medioVacio("Jujuy"), duracion: 17, costoSeg: 430.99, pases: Object.fromEntries(dias.map((d) => [d, 1])) };
    // 12 pases × 17" = 204" × 430,99 = 87.921,96 − 15 % = 74.733,67
    expect(calcularMedio(m, 15, 1.4, dias).costoReal).toBe(74733.67);
  });
});
