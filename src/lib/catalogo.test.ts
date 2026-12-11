import { describe, expect, it } from "vitest";
import { coincide, leerEstado, textoMarkup, urlCatalogo } from "./catalogo";

describe("catálogo", () => {
  it("lee la dirección con valores por defecto", () => {
    expect(leerEstado({})).toEqual({ tab: "conceptos", q: "", area: "", editar: "" });
    expect(leerEstado({ tab: "clientes", q: " arcor " }).q).toBe("arcor");
    expect(leerEstado({ tab: "cualquiera" }).tab).toBe("conceptos");
  });

  it("arma links y limpia todo al cambiar de pestaña", () => {
    const e = leerEstado({ q: "promo", area: "a1" });
    expect(urlCatalogo(e, { editar: "x" })).toBe("/catalogo?q=promo&area=a1&editar=x");
    expect(urlCatalogo(e, { tab: "clientes" })).toBe("/catalogo?tab=clientes");
    expect(urlCatalogo(e, { q: "", area: "" })).toBe("/catalogo");
  });

  it("busca sin importar tildes ni mayúsculas", () => {
    expect(coincide("PERGOLA", "Pérgola 3×3")).toBe(true);
    expect(coincide("", null)).toBe(true);
    expect(coincide("zzz", "Promotora", null)).toBe(false);
  });

  it("muestra el markup como porcentaje", () => {
    expect(textoMarkup(1.4)).toBe("+40 %");
    expect(textoMarkup(1.25)).toBe("+25 %");
    expect(textoMarkup(null)).toBeNull();
  });
});
