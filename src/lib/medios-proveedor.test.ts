import { describe, expect, it } from "vitest";
import { buscarEmisora, buscarSoporte, descripcionSoporte, tipoEmisora, type MedioProveedor } from "./medios-proveedor";

const m = (x: Partial<MedioProveedor>): MedioProveedor => ({ id: "x", proveedor: "LV12", clase: "emisora", nombre: "", tipo: null, provincia: null, medida: null, ...x });
const lista = [
  m({ id: "e1", nombre: "Canal 10", tipo: "tv", provincia: "Tucumán" }),
  m({ id: "s1", clase: "soporte", proveedor: "Vía Norte", nombre: "Av. Mate de Luna 2400", tipo: "Cartel", provincia: "Tucumán", medida: "8 × 3 m" }),
];

describe("medios por proveedor", () => {
  it("encuentra la emisora sin importar mayúsculas ni espacios", () => {
    expect(buscarEmisora(lista, "  canal 10 ")?.id).toBe("e1");
    expect(buscarEmisora(lista, "Canal 1")).toBeUndefined();
    expect(tipoEmisora(lista[0])).toBe("tv");
  });
  it("describe el soporte y lo encuentra por esa descripción", () => {
    expect(descripcionSoporte(lista[1])).toBe("Cartel · Tucumán · Av. Mate de Luna 2400 · 8 × 3 m");
    expect(buscarSoporte(lista, "cartel · tucumán · av. mate de luna 2400 · 8 × 3 m")?.proveedor).toBe("Vía Norte");
    expect(buscarSoporte(lista, "Canal 10")).toBeUndefined();
  });
});
