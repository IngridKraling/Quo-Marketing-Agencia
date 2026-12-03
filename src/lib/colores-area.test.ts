import { describe, expect, it } from "vitest";
import { PALETA_AREAS, SIN_COLOR, colorDeArea } from "./colores-area";

describe("colorDeArea", () => {
  const areas = [{ id: "a", color: "#123456" }, { id: "b", color: null }, { id: "c", color: "rojo" }];
  it("usa el color elegido en Configuración", () => expect(colorDeArea(areas, "a")).toBe("#123456"));
  it("sin color (o inválido), el de la paleta según su posición", () => {
    expect(colorDeArea(areas, "b")).toBe(PALETA_AREAS[1]);
    expect(colorDeArea(areas, "c")).toBe(PALETA_AREAS[2]);
  });
  it("área desconocida: gris", () => expect(colorDeArea(areas, "x")).toBe(SIN_COLOR));
});
