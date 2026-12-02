import { describe, expect, it } from "vitest";
import { filaHistorial, resumenHistorial } from "./historial";

const p = (fecha: string, id = fecha) => ({ id, codigo: `X-${id}`, titulo: "T", estado: "aprobado", fecha });

describe("historial de precios", () => {
  it("costo por unidad (precio × horas × días) y por medida (cotización / piezas y por m²)", () => {
    expect(filaHistorial({ precio_unitario: 9300, cantidad: 3, horas: 6, dias: null, proveedor: "Quo" }, p("2026-11-01"))?.costoUnitario).toBe(55800);
    const m = filaHistorial({ cotizacion_total: 210000, cantidad: 2, base: 0.6, altura: 0.6, proveedor: " Publisite " }, p("2026-11-01"))!;
    expect([m.costoUnitario, m.costoM2, m.proveedor]).toEqual([105000, 291666.67, "Publisite"]);
    expect(filaHistorial({ precio_unitario: null }, p("2026-11-01"))).toBeNull();
  });
  it("último, más barato de 6 meses y variación del mismo proveedor", () => {
    const filas = [
      filaHistorial({ cotizacion_total: 180000, cantidad: 2, base: 0.6, altura: 0.6, proveedor: "Publisite" }, p("2026-06-10")),
      filaHistorial({ cotizacion_total: 90000, cantidad: 1, base: 0.6, altura: 0.6, proveedor: "MG" }, p("2026-11-01")),
      filaHistorial({ cotizacion_total: 210000, cantidad: 2, base: 0.6, altura: 0.6, proveedor: "Publisite" }, p("2026-11-28")),
      filaHistorial({ cotizacion_total: 50000, cantidad: 1, base: 0.6, altura: 0.6, proveedor: "Viejo" }, p("2025-12-01")),
    ].filter((x) => x != null);
    const r = resumenHistorial(filas, "2026-12-02");
    expect(r.ultima?.proveedor).toBe("Publisite");
    expect(r.porM2).toBe(true);
    expect(r.masBarata?.proveedor).toBe("MG"); // el de 2025 queda fuera de los 6 meses
    expect(r.variacionPct).toBe(16.67); // Publisite: de 250.000 a 291.666,67 por m²
    expect(r.filas.map((f) => f.fecha)).toEqual(["2026-11-28", "2026-11-01", "2026-06-10", "2025-12-01"]);
  });
});
