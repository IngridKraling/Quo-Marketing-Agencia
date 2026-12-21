import { describe, expect, it } from "vitest";
import { buscarParecido, palabras } from "./proveedores-sigma";

describe("unir proveedores con Sigma", () => {
  const sigma = [
    "GABRIEL ALEJANDRO MENDEZ", "MARCELO LUIS MENDEZ", "WALTER FEDERICO HAHN", "Tucano Gustavo Ro", "PUBLISITE S.R.L.",
    "CARPAS  YERBA BUENA S.R.L.", "DAVID NAZARENO LERA", "FC GRAFICA S. A. S.", "WALTER RODOLFO MARTINEZ", "NOA PRINT SRL",
    "TRANSPORTE MARTINEZ S. A. S.",
  ].map((nombre, i) => ({ id: String(i), nombre }));
  const de = (n: string) => buscarParecido(n, sigma)?.nombre ?? null;

  it("limpia el nombre", () => {
    expect(palabras("FC GRAFICA S. A. S.")).toEqual(["fc", "grafica"]);
    expect(palabras("Carpas Yerba Buena - Manzana")).toEqual(["carpas", "yerba", "buena", "manzana"]);
    expect(palabras("PUBLISITE S.R.L.")).toEqual(["publisite"]);
  });

  it("encuentra el mismo proveedor", () => {
    expect(de("Publisite")).toBe("PUBLISITE S.R.L.");
    expect(de("FC Grafica")).toBe("FC GRAFICA S. A. S.");
    expect(de("Walter Rodolfo Martinez")).toBe("WALTER RODOLFO MARTINEZ");
    expect(de("Walter Hahn")).toBe("WALTER FEDERICO HAHN");
    expect(de("Gabriel Mendez")).toBe("GABRIEL ALEJANDRO MENDEZ");
    expect(de("Carpas Yerba Buena - Manzana")).toBe("CARPAS  YERBA BUENA S.R.L.");
  });

  it("si hay dudas, no une", () => {
    expect(de("Nazareno")).toBeNull();
    expect(de("Gustavo Roberto Tucano")).toBeNull();
    expect(de("Grafica NOA")).toBeNull();
    expect(de("MG Grafica")).toBeNull();
    expect(de("Martinez")).toBeNull();
  });
});
