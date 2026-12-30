import { describe, expect, it } from "vitest";
import { buscarConceptos, proponer, type LineaHistorial } from "./propuesta";

const l = (presupuestoId: string, concepto: string, clienteId = "ccu", fecha = "2026-10-01", extra: Partial<LineaHistorial> = {}): LineaHistorial => ({
  presupuestoId, clienteId, areaId: "btl", fecha, rubro_id: "r1", concepto_id: null, concepto, observaciones: null, origen: "proveedor",
  proveedor: "P", unidad: "Hora", precio_unitario: 100, cantidad: 1, horas: 4, dias: 1, markup: null, markup_concepto: 1.4, ...extra,
});

describe("proponer", () => {
  const hist = [
    l("a", "Promotoras"), l("a", "Supervisor"), l("a", "Viaticos promotoras"),
    l("b", "Promotoras", "ccu", "2026-11-01", { cantidad: 3 }), l("b", "Flete"),
    l("c", "Promotoras"), l("c", "Supervisor"),
    l("x", "Juego de bolos", "arca"),
  ];

  it("con 2 o más del mismo cliente usa solo esos, del más usado al menos usado", () => {
    const r = proponer(hist, { clienteId: "ccu", areaId: "btl", yaEstan: new Set() });
    expect(r.mismoCliente).toBe(true);
    expect(r.parecidos).toBe(3);
    expect(r.propuestas.map((p) => [p.concepto, p.veces, p.tildada])).toEqual([
      ["Promotoras", 3, true], ["Supervisor", 2, true], ["Flete", 1, false], ["Viaticos promotoras", 1, false],
    ]);
  });

  it("copia la línea de la última vez y saca lo que ya está", () => {
    const r = proponer(hist, { clienteId: "ccu", areaId: "btl", yaEstan: new Set(["t:supervisor"]) });
    expect(r.propuestas.find((p) => p.concepto === "Promotoras")!.linea.cantidad).toBe(3);
    expect(r.propuestas.some((p) => p.concepto === "Supervisor")).toBe(false);
  });

  it("cliente nuevo: usa toda el área", () => {
    const r = proponer(hist, { clienteId: "nuevo", areaId: "btl", yaEstan: new Set() });
    expect(r.mismoCliente).toBe(false);
    expect(r.parecidos).toBe(4);
    expect(r.propuestas.some((p) => p.concepto === "Juego de bolos")).toBe(true);
  });

  it("sin área no propone nada", () => {
    expect(proponer(hist, { clienteId: "ccu", areaId: null, yaEstan: new Set() }).propuestas).toEqual([]);
  });
});

describe("buscarConceptos", () => {
  const cs = [{ nombre: "Promotoras", proveedor: "Quo" }, { nombre: "Traslado de promotoras", proveedor: null }, { nombre: "Flete", proveedor: "Norte" }];
  it("busca sin tildes y pone primero los que empiezan igual", () => {
    expect(buscarConceptos(cs, "promo", () => "Personal").map((c) => c.nombre)).toEqual(["Promotoras", "Traslado de promotoras"]);
    expect(buscarConceptos(cs, "logística", (c) => (c.nombre === "Flete" ? "Logística y flete" : "x")).map((c) => c.nombre)).toEqual(["Flete"]);
  });
});
