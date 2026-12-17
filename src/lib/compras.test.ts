import { describe, expect, it } from "vitest";
import { eerrPorRubro, estadoPago, itemSinAsignar, repartirCuotas, sumarMeses, textoCuenta, totalesCompra, type CuentaSigma } from "./compras";

describe("compras", () => {
  it("suma neto, IVA, percepciones y total", () => {
    expect(totalesCompra([{ neto: 120000, iva_pct: 21 }, { neto: 95000, iva_pct: 21 }, { neto: 18000, iva_pct: 10.5 }], 4660)).toEqual({
      neto: 233000, iva: 47040, percepciones: 4660, total: 284700,
    });
    expect(textoCuenta({ cuenta: "CMV BTL", subcuenta: 19, nombre: "GRAFICA" })).toBe("CMV BTL · 19 GRAFICA");
  });

  it("reparte en cuotas mensuales", () => {
    expect(sumarMeses("2027-01-31", 1)).toBe("2027-02-28");
    expect(sumarMeses("2026-12-10", 2)).toBe("2027-02-10");
    const c = repartirCuotas(100, 3, "2027-01-10");
    expect(c.map((x) => [x.numero, x.vencimiento, x.importe])).toEqual([[1, "2027-01-10", 33.33], [2, "2027-02-10", 33.33], [3, "2027-03-10", 33.34]]);
    expect(repartirCuotas(50, 0, null)).toHaveLength(1);
  });

  it("dice qué ítems están sin asignar", () => {
    const cuentas = new Map<string, CuentaSigma>([
      ["btl", { id: "btl", cuenta: "CMV BTL", subcuenta: 19, nombre: "GRAFICA", area_id: "a-btl" }],
      ["ag", { id: "ag", cuenta: "CMV AGENCIA", subcuenta: 1, nombre: "BIDONES", area_id: "a-ag" }],
    ]);
    expect(itemSinAsignar({ cuenta_id: null, presupuesto_id: "p" }, cuentas, "a-ag")).toBe(true);
    expect(itemSinAsignar({ cuenta_id: "btl", presupuesto_id: null }, cuentas, "a-ag")).toBe(true);
    expect(itemSinAsignar({ cuenta_id: "btl", presupuesto_id: "p" }, cuentas, "a-ag")).toBe(false);
    expect(itemSinAsignar({ cuenta_id: "ag", presupuesto_id: null }, cuentas, "a-ag")).toBe(false);
  });

  it("calcula el estado del pago", () => {
    const cuota = (v: string | null, pagada = false) => ({ numero: 1, vencimiento: v, importe: 1, pagada, fecha_pago: null });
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
