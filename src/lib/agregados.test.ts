import { describe, expect, it } from "vitest";
import { codigoAgregado, importeConSumados, juntarSumadas } from "./agregados";

describe("codigoAgregado", () => {
  it("arranca en A1 y sigue después del más alto", () => {
    expect(codigoAgregado("TM-ARCA-002", [])).toBe("TM-ARCA-002-A1");
    expect(codigoAgregado("TM-ARCA-002", ["TM-ARCA-002-A1", "TM-ARCA-002-A3", "TM-ARCA-0021-A9", null])).toBe("TM-ARCA-002-A4");
  });
});

describe("juntarSumadas", () => {
  const fila = (id: string, importe: number, sumadaA: string | null = null) => ({ id, sumadaA, presupuestoId: `p-${id}`, codigo: id.toUpperCase(), titulo: `T ${id}`, importe });
  it("suma los agregados en la fila del original", () => {
    const r = juntarSumadas([fila("a", 1000), fila("b", 200, "a"), fila("c", 50, "a"), fila("d", 10)]);
    expect(r.map((f) => f.id)).toEqual(["a", "d"]);
    expect(r[0].sumados.map((s) => s.codigo)).toEqual(["B", "C"]);
    expect(importeConSumados(r[0])).toBe(1250);
    expect(importeConSumados(r[1])).toBe(10);
  });
  it("si la fila del original no está, el agregado queda aparte", () => {
    const r = juntarSumadas([fila("b", 200, "a")]);
    expect(r.map((f) => f.id)).toEqual(["b"]);
    expect(r[0].sumados).toEqual([]);
  });
});
