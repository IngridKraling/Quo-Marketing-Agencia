import { describe, expect, it } from "vitest";
import { claveConcepto, claveDocumento, claveRazonSocial, repetido } from "./duplicados";

describe("duplicados", () => {
  it("conceptos: tildes, mayúsculas, signos y plurales", () => {
    expect(claveConcepto("Cartelería")).toBe(claveConcepto("carteleria"));
    expect(claveConcepto("Ploteos")).toBe(claveConcepto("Ploteo"));
    expect(claveConcepto("Cambio de lonas")).toBe(claveConcepto("cambio de lona"));
    expect(claveConcepto("Promotoras")).not.toBe(claveConcepto("Promotores de venta"));
  });
  it("razón social: puntos, guiones y forma legal", () => {
    expect(claveRazonSocial("PUKA-YANA S.A.")).toBe(claveRazonSocial("PUKA YANA SA"));
    expect(claveRazonSocial("C.C.U.")).toBe(claveRazonSocial("CCU"));
    expect(claveRazonSocial("Benjamin Terraf S. R. L.")).toBe(claveRazonSocial("BENJAMIN TERRAF SRL"));
    expect(claveRazonSocial("Quo Marketing")).not.toBe(claveRazonSocial("Quo Eventos"));
  });
  it("documento: solo números y descarta vacíos o ceros", () => {
    expect(claveDocumento("30-71019277-0")).toBe("30710192770");
    expect(claveDocumento("0")).toBe("");
    expect(claveDocumento("- -")).toBe("");
  });
  it("repetido no se cuenta a sí mismo", () => {
    const l = [{ id: "a", n: "x" }, { id: "b", n: "y" }];
    expect(repetido(l, "x", (v) => v.n, "a")).toBeNull();
    expect(repetido(l, "x", (v) => v.n, "b")?.id).toBe("a");
  });
});
