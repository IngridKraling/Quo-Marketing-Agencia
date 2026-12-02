import { describe, expect, it } from "vitest";
import { normalizarNumero } from "./campo-numero";

describe("normalizarNumero", () => {
  it("coma o punto, con el 0 adelante", () => {
    expect(normalizarNumero(".95")).toBe("0,95");
    expect(normalizarNumero(",5")).toBe("0,5");
    expect(normalizarNumero("0.3")).toBe("0,3");
    expect(normalizarNumero("0,3")).toBe("0,3");
    expect(normalizarNumero("12")).toBe("12");
    expect(normalizarNumero("1,2,3")).toBe("1,23");
    expect(normalizarNumero("abc")).toBe("");
    expect(normalizarNumero("-4")).toBe("4");
  });
});
