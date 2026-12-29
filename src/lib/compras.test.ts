import { describe, expect, it } from "vitest";
import {
  eerrPorRubro,
  estadoPago,
  impPorDefecto,
  itemSinAsignar,
  lineasIva,
  repartirCuotas,
  signo,
  sumarDias,
  sumarMeses,
  textoCuenta,
  tipoSigma,
  totalesCompra,
  type CuentaSigma,
} from "./compras";

describe("compras", () => {
  it("suma subtotal, IVA, percepciones y total (como Sigma)", () => {
    const items = [{ neto: 120000, imp: "G21" }, { neto: 95000, imp: "G21" }, { neto: 18000, imp: "G10" }, { neto: 4660, imp: "PIB" }, { neto: 1000, imp: "EXE" }];
    expect(totalesCompra(items)).toEqual({ neto: 234000, iva: 47040, percepciones: 4660, total: 285700 });
    expect(lineasIva(items)).toEqual([{ imp: "I21", monto: 45150 }, { imp: "I10", monto: 1890 }]);
    expect(textoCuenta({ codigo: 70007, subcuenta: 1, nombre: "PLAN DE MEDIOS" })).toBe("70007-1 PLAN DE MEDIOS");
    expect(textoCuenta({ codigo: 8007, subcuenta: null, nombre: "PERCEPCIONES DE I.V.A." })).toBe("8007 PERCEPCIONES DE I.V.A.");
  });

  it("entiende los comprobantes de Sigma", () => {
    expect([tipoSigma("FA"), tipoSigma("CB"), tipoSigma("DC")]).toEqual(["F", "C", "D"]);
    expect([signo("FA"), signo("CA"), signo("DA")]).toEqual([1, -1, 1]);
    expect([impPorDefecto("FA"), impPorDefecto("FB"), impPorDefecto("CC"), impPorDefecto("CA")]).toEqual(["G21", "EXE", "EXE", "G21"]);
  });

  it("reparte en cuotas a 30, 60, 90 días", () => {
    expect(sumarMeses("2027-01-31", 1)).toBe("2027-02-28");
    expect(sumarDias("2026-12-18", 30)).toBe("2027-01-17");
    const c = repartirCuotas(100, 3, "2026-12-18");
    expect(c.map((x) => [x.numero, x.plazo, x.vencimiento, x.importe])).toEqual([
      [1, 30, "2027-01-17", 33.33],
      [2, 60, "2027-02-16", 33.33],
      [3, 90, "2027-03-18", 33.34],
    ]);
    expect(repartirCuotas(50, 0, null)).toHaveLength(1);
  });

  it("dice qué ítems están sin asignar", () => {
    const cuentas = new Map<string, CuentaSigma>([
      ["btl", { id: "btl", codigo: 70005, cuenta: "CMV BTL", subcuenta: 19, nombre: "GRAFICA", area_id: "a-btl" }],
      ["ag", { id: "ag", codigo: 70002, cuenta: "CMV AGENCIA", subcuenta: 1, nombre: "BIDONES", area_id: "a-ag" }],
      ["perc", { id: "perc", codigo: 8013, cuenta: "PERCEPCIONES", subcuenta: 901, nombre: "CAPITAL FEDERAL", area_id: null }],
    ]);
    expect(itemSinAsignar({ cuenta_id: null, presupuesto_id: "p" }, cuentas, "a-ag")).toBe(true);
    expect(itemSinAsignar({ cuenta_id: "btl", presupuesto_id: null }, cuentas, "a-ag")).toBe(true);
    expect(itemSinAsignar({ cuenta_id: "btl", presupuesto_id: "p" }, cuentas, "a-ag")).toBe(false);
    expect(itemSinAsignar({ cuenta_id: "ag", presupuesto_id: null }, cuentas, "a-ag")).toBe(false);
    expect(itemSinAsignar({ cuenta_id: "perc", presupuesto_id: null }, cuentas, "a-ag")).toBe(false);
    expect(itemSinAsignar({ cuenta_id: null, presupuesto_id: null, imp: "PIB" }, cuentas, "a-ag")).toBe(false);
  });

  it("calcula el estado del pago", () => {
    const cuota = (v: string | null, pagada = false) => ({ numero: 1, plazo: null, vencimiento: v, importe: 1, pagada, fecha_pago: null });
    expect(estadoPago([cuota("2026-12-01", true)], "2026-12-17").tipo).toBe("pagada");
    expect(estadoPago([cuota("2026-12-10")], "2026-12-17")).toMatchObject({ tipo: "vencida", dias: -7 });
    expect(estadoPago([cuota("2026-12-20")], "2026-12-17")).toMatchObject({ tipo: "por_vencer", dias: 3 });
    expect(estadoPago([cuota("2027-02-20")], "2026-12-17").tipo).toBe("pendiente");
  });

  it("arma el estado de resultados por rubro", () => {
    const r = eerrPorRubro(
      [
        { id: "l1", rubroId: "personal", concepto: "Promotora", costo: 1000 },
        { id: "l2", rubroId: "personal", concepto: "Supervisor", costo: 500 },
        { id: "l3", rubroId: "grafica", concepto: "Banner", costo: 300 },
      ],
      [{ neto: 1100, linea_id: "l1" }, { neto: 250, linea_id: "l3" }, { neto: 40, linea_id: null }],
    );
    expect(r.rubros).toEqual([
      { rubroId: "personal", presupuestado: 1500, real: 1600, facturas: 1100, pendientes: 1 },
      { rubroId: "grafica", presupuestado: 300, real: 250, facturas: 250, pendientes: 0 },
    ]);
    expect(r).toMatchObject({ noPresupuestado: 40, costoPresupuestado: 1800, costoReal: 1890, conFactura: 1390, pendientes: 1 });
  });
});

describe("compra a todo el presupuesto", () => {
  it("se reparte entre las líneas sin factura, en proporción a lo presupuestado", () => {
    const lineas = [
      { id: "a", rubroId: "r1", concepto: "A", costo: 300 },
      { id: "b", rubroId: "r1", concepto: "B", costo: 100 },
      { id: "c", rubroId: "r2", concepto: "C", costo: 600 },
    ];
    const r = eerrPorRubro(lineas, [
      { neto: 650, linea_id: "c" },
      { neto: 500, linea_id: null, todo: true },
    ]);
    expect(r.costoReal).toBe(1150);
    expect(r.noPresupuestado).toBe(0);
    expect(r.pendientes).toBe(0);
    expect(r.rubros.find((x) => x.rubroId === "r1")?.real).toBe(500);
  });
  it("si todas las líneas tienen factura, cuenta como no presupuestado", () => {
    const r = eerrPorRubro([{ id: "a", rubroId: null, concepto: "A", costo: 100 }], [{ neto: 100, linea_id: "a" }, { neto: 50, linea_id: null, todo: true }]);
    expect(r.noPresupuestado).toBe(50);
  });
});

describe("costo real: compras, si no lo cargado a mano, si no lo presupuestado", () => {
  it("usa el manual cuando la línea no tiene factura", () => {
    const r = eerrPorRubro(
      [
        { id: "a", rubroId: "r", concepto: "A", costo: 100, manual: null },
        { id: "b", rubroId: "r", concepto: "B", costo: 200, manual: 250 },
        { id: "c", rubroId: "r", concepto: "C", costo: 300, manual: 999 },
        { id: "d", rubroId: "r", concepto: "Gasto extra", costo: 0, manual: 40 },
      ],
      [{ neto: 280, linea_id: "c" }],
    );
    // a pendiente (100) + b manual (250) + c factura (280) + d manual (40)
    expect(r.costoReal).toBe(670);
    expect(r.pendientes).toBe(1);
  });
});

describe("costo real cargado", () => {
  it("no cuenta lo presupuestado de las líneas pendientes", () => {
    const r = eerrPorRubro(
      [
        { id: "a", rubroId: null, concepto: "A", costo: 100, manual: null },
        { id: "b", rubroId: null, concepto: "B", costo: 200, manual: 150 },
      ],
      [{ neto: 30, linea_id: null }],
    );
    expect(r.costoReal).toBe(280);
    expect(r.cargado).toBe(180);
  });
});

describe("personal a su rubro", () => {
  it("se reparte entre las líneas del rubro Personal; sin líneas de ese rubro, no presupuestado", () => {
    const lineas = [
      { id: "a", rubroId: "pers", concepto: "Ayudantes", costo: 600 },
      { id: "b", rubroId: "pers", concepto: "Promotoras", costo: 400 },
      { id: "c", rubroId: "otro", concepto: "Lonas", costo: 1000 },
    ];
    const r = eerrPorRubro(lineas, [{ neto: 500, linea_id: null, rubro: "pers" }]);
    expect(r.rubros.find((x) => x.rubroId === "pers")).toMatchObject({ real: 500, pendientes: 0 });
    expect(r.costoReal).toBe(1500);
    expect(r.cargado).toBe(500);
    const s = eerrPorRubro([{ id: "c", rubroId: "otro", concepto: "Lonas", costo: 1000 }], [{ neto: 500, linea_id: null, rubro: "pers" }]);
    expect(s.noPresupuestado).toBe(500);
  });
});
