import { describe, expect, it } from "vitest";
import { strFromU8, unzipSync } from "fflate";
import { crearExcelOrden } from "./orden-excel";
import { aplicarPatron, mesesDeOrden, type MedioOrden, type Orden } from "./orden-publicidad";

const [sep, oct] = mesesDeOrden("2026-09-14", "2026-10-31");
const medio = (x: Partial<MedioOrden>): MedioOrden => ({
  id: "m", plaza: "Santiago", proveedor: "Grupo Norte", radio: "LA 100", horario: "Rotativos", duracion: 17, costoSeg: 175,
  markup: null, ventaSegManual: null, pases: {}, ...x,
});
const conPases = (m: MedioOrden, n: number) => aplicarPatron(aplicarPatron(m, sep.dias, n, null, null), oct.dias, n, null, null);
const orden: Orden = {
  campana: "Sep / Oct 2026", desde: "2026-09-14", hasta: "2026-10-31", comisionPct: 15,
  medios: [conPases(medio({ id: "a" }), 3), conPases(medio({ id: "b", radio: "MUJER", proveedor: "Otra radio" }), 2)],
};
const hoja = (bytes: Uint8Array) => strFromU8(unzipSync(bytes)["xl/worksheets/sheet1.xml"]);
const textos = (xml: string) => [...xml.matchAll(/<t xml:space="preserve">([^<]*)<\/t>/g)].map((m) => m[1]);
const numeros = (xml: string) => [...xml.matchAll(/<v>([^<]*)<\/v>/g)].map((m) => Number(m[1]));

describe("Excel de la orden de publicidad", () => {
  it("proveedor: la orden completa a costo, con la comisión de agencia y el IVA", () => {
    const xml = hoja(crearExcelOrden(orden, "proveedor", { marca: "Cerveza Norte", markupDefault: 1.4 }));
    const t = textos(xml);
    expect(t).toEqual(expect.arrayContaining(["Orden de Publicidad", "Campaña: Sep / Oct 2026", "Marca: Cerveza Norte", "SEPTIEMBRE 2026", "OCTUBRE 2026", "LA 100", "MUJER", "Costo (Seg.)", "Comisión de agencia (15 %)", "Subtotal"]));
    // 13 + 22 días hábiles; (3 + 2) pases × 17" × $ 175
    const neto = 35 * 5 * 17 * 175;
    const n = numeros(xml);
    expect(n).toContain(neto);
    expect(n).toContain(-neto * 0.15);
    expect(n).toContain(Math.round(neto * 0.85 * 1.21 * 100) / 100);
  });

  it("cliente: precio de venta por segundo, sin comisión", () => {
    const xml = hoja(crearExcelOrden(orden, "cliente", { marca: null, markupDefault: 1.4 }));
    const t = textos(xml);
    expect(t).toContain("Precio (Seg.)");
    expect(t.some((x) => x.startsWith("Comisión"))).toBe(false);
    expect(numeros(xml)).toContain(208.25); // 175 × 0,85 × 1,4
  });
});
