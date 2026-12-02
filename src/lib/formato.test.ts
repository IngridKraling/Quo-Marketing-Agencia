import { describe, expect, it } from "vitest";
import { parsearMonto, pesos } from "./formato";

describe("montos", () => {
  it("muestra pesos con puntos de miles y coma decimal", () => {
    expect(pesos(30000).replace(/\s/g, " ")).toBe("$ 30.000,00");
  });

  it("lee lo que se escribe a mano", () => {
    expect(parsearMonto("$ 30.000,50")).toBe(30000.5);
    expect(parsearMonto("30000")).toBe(30000);
    expect(parsearMonto("30.000")).toBe(30000);
    expect(parsearMonto("1.250.000")).toBe(1250000);
    expect(parsearMonto("1,5")).toBe(1.5);
    expect(parsearMonto("30000.5")).toBe(30000.5);
    expect(parsearMonto("")).toBeNull();
    expect(parsearMonto("abc")).toBeNull();
  });

  it("vuelve al mismo número después de formatear", () => {
    for (const n of [0, 6200, 30000, 1234567.89]) expect(parsearMonto(pesos(n))).toBe(n);
  });
});

import { cursorDespuesDeFormatear, formatearMientrasEscribe } from "./formato";

describe("formato mientras se escribe", () => {
  it("agrega los puntos de miles y respeta la coma", () => {
    expect(formatearMientrasEscribe("2")).toBe("$ 2");
    expect(formatearMientrasEscribe("2000")).toBe("$ 2.000");
    expect(formatearMientrasEscribe("$ 20.0000")).toBe("$ 200.000");
    expect(formatearMientrasEscribe("1234567")).toBe("$ 1.234.567");
    expect(formatearMientrasEscribe("1234,")).toBe("$ 1.234,");
    expect(formatearMientrasEscribe("1234,567")).toBe("$ 1.234,56");
    expect(formatearMientrasEscribe("$ 1.500.")).toBe("$ 1.500,");
    expect(formatearMientrasEscribe(",5")).toBe("$ 0,5");
    expect(formatearMientrasEscribe("007")).toBe("$ 7");
    expect(formatearMientrasEscribe("$ ")).toBe("");
    expect(formatearMientrasEscribe("")).toBe("");
  });
  it("lo formateado se lee como el mismo número", () => {
    for (const t of ["2000", "1234567", "1234,5", "100000,25"]) expect(parsearMonto(formatearMientrasEscribe(t))).toBe(Number(t.replace(",", ".")));
  });
  it("el cursor queda después de lo que se escribió", () => {
    // "$ 20.0000" con el cursor al final → "$ 200.000", cursor al final.
    expect(cursorDespuesDeFormatear("$ 20.0000", 9, "$ 200.000")).toBe(9);
    // Escribir un 5 al principio de "$ 200.000" → "$ 5200.000" → "$ 5.200.000", cursor después del 5.
    expect(cursorDespuesDeFormatear("$ 5200.000", 3, "$ 5.200.000")).toBe(3);
  });
});
