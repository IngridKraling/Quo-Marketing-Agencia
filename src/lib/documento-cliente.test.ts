import { describe, expect, it } from "vitest";
import { fechaLarga, firmaDocumento, htmlDocumento, numeroEnLetras, plata, plataEnLetras, textoFechas, vineta } from "./documento-cliente";

describe("documento para el cliente", () => {
  it("escribe las fechas", () => {
    expect(fechaLarga("2026-10-19")).toBe("Lunes 19 de Octubre de 2026");
    expect(textoFechas("2026-10-23")).toBe("Viernes 23 de Octubre de 2026");
    expect(textoFechas("2026-10-23", "2026-10-23")).toBe("Viernes 23 de Octubre de 2026");
    expect(textoFechas("2026-10-23", "2026-10-24")).toBe("23 y 24 de Octubre de 2026");
    expect(textoFechas("2026-10-23", "2026-10-25")).toBe("23, 24 y 25 de Octubre de 2026");
    expect(textoFechas("2026-10-05", "2026-10-30")).toBe("Del 5 al 30 de Octubre de 2026");
    expect(textoFechas("2026-10-30", "2026-11-02")).toBe("Del 30 de Octubre al 2 de Noviembre de 2026");
    expect(textoFechas("2026-12-30", "2027-01-02")).toBe("Del 30 de Diciembre de 2026 al 2 de Enero de 2027");
    expect(textoFechas(null)).toBeNull();
  });

  it("escribe los números en letras", () => {
    expect(numeroEnLetras(6057320)).toBe("seis millones cincuenta y siete mil trescientos veinte");
    expect(numeroEnLetras(7037320)).toBe("siete millones treinta y siete mil trescientos veinte");
    expect(numeroEnLetras(1000000)).toBe("un millón");
    expect(numeroEnLetras(21000)).toBe("veintiún mil");
    expect(numeroEnLetras(101)).toBe("ciento uno");
    expect(numeroEnLetras(100)).toBe("cien");
    expect(numeroEnLetras(1001)).toBe("mil uno");
    expect(numeroEnLetras(31_500_000)).toBe("treinta y un millones quinientos mil");
    expect(plata(1632320)).toBe("$1.632.320");
    expect(plata(10.5)).toBe("$10,50");
    expect(plataEnLetras(1500.25)).toBe("$1.500,25 (pesos mil quinientos con 25/100)");
  });

  it("arma cada viñeta", () => {
    expect(vineta({ concepto: "Promotora", textoCliente: "Promotoras con uniforme de la marca", cantidad: 2, dias: 3, horas: 8, unidad: "hora" }))
      .toBe("2 Promotoras con uniforme de la marca, durante 3 días, 8 hs.");
    expect(vineta({ concepto: "Promotora", cantidad: 2, dias: 1, horas: 8, unidad: "hora" })).toBe("2 Promotoras, 8 hs.");
    expect(vineta({ concepto: "Pérgola 3×3", cantidad: 1, dias: 3, unidad: "unidad", horas: 8 })).toBe("Pérgola 3×3, por 3 días.");
    expect(vineta({ concepto: "Seguro y ART", cantidad: 1 })).toBe("Seguro y ART.");
    expect(vineta({ concepto: "Lona", cantidad: 1, base: 3, altura: 1.5 })).toBe("Lona, medida 300 × 150 cm.");
    expect(vineta({ concepto: "DJ", cantidad: 2 })).toBe("2 DJ.");
  });

  it("arma la carta y su huella", () => {
    const d = {
      fechaElaboracion: "2026-10-19", cliente: "Bocado", titulo: "Activación <Expo>", fechaEvento: "2026-10-23", fechaEventoHasta: "2026-10-25", lugar: "",
      rubros: [{ nombre: "Personal", total: 1000, lineas: [{ concepto: "Promotora", cantidad: 2 }] }], total: 1000,
    };
    const html = htmlDocumento(d);
    expect(html).toContain("Lunes 19 de Octubre de 2026");
    expect(html).toContain("Activación &lt;Expo&gt;");
    expect(html).toContain("23, 24 y 25 de Octubre de 2026");
    expect(html).not.toContain("Lugar");
    expect(html).toContain("<li>2 Promotoras.</li>");
    expect(html).toContain("$1.000 (pesos mil) + IVA");
    expect(firmaDocumento(d)).not.toBe(firmaDocumento({ ...d, total: 1001 }));
  });
});
