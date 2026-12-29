import { describe, expect, it } from "vitest";
import {
  claveImputacion,
  cuentaLiquidacion,
  sedeDeTurnos,
  formatoAlias,
  formatoCbu,
  formatoCuil,
  formatoTelefono,
  deClaveImputacion,
  repartirExtras,
  estadoPeriodo,
  horasExtraFijo,
  importesPorPersona,
  importesPorPresupuesto,
  nombrePeriodo,
  nombreProlijo,
  numeroLiquidacion,
  periodoDe,
  periodosDelMes,
  personaDeConnecteam,
  personasDeExcel,
  proveedorLiquidacion,
  redondearHoras,
  sedeDeUbicacion,
  turnosDeReporte,
} from "./personal";

describe("redondearHoras", () => {
  it("hasta 14 min abajo, 15 a 44 media hora, 45 o más arriba", () => {
    expect(redondearHoras(7 + 10 / 60)).toBe(7);
    expect(redondearHoras(7 + 25 / 60)).toBe(7.5);
    expect(redondearHoras(7 + 44 / 60)).toBe(7.5);
    expect(redondearHoras(7 + 45 / 60)).toBe(8);
    expect(redondearHoras(0)).toBe(0);
  });
});

describe("períodos", () => {
  it("semana de lunes a domingo", () => {
    expect(periodoDe("ayudantes", "2026-12-24")).toEqual({ desde: "2026-12-21", hasta: "2026-12-27" });
    expect(periodoDe("ayudantes", "2026-12-21")).toEqual({ desde: "2026-12-21", hasta: "2026-12-27" });
    expect(periodoDe("ayudantes", "2026-12-27")).toEqual({ desde: "2026-12-21", hasta: "2026-12-27" });
  });
  it("quincenas y mes", () => {
    expect(periodoDe("promotoras", "2026-02-20")).toEqual({ desde: "2026-02-16", hasta: "2026-02-28" });
    expect(periodoDe("promotoras", "2026-12-15")).toEqual({ desde: "2026-12-01", hasta: "2026-12-15" });
    expect(periodoDe("fijos", "2026-12-15")).toEqual({ desde: "2026-12-01", hasta: "2026-12-31" });
  });
  it("las semanas que arrancan en el mes", () => {
    expect(periodosDelMes("ayudantes", "2026-12").map((p) => p.desde)).toEqual(["2026-12-07", "2026-12-14", "2026-12-21", "2026-12-28"]);
    expect(periodosDelMes("promotoras", "2026-12")).toHaveLength(2);
  });
  it("nombres", () => {
    expect(nombrePeriodo("ayudantes", "2026-12-21", "2026-12-27")).toBe("Semana 21 al 27/12");
    expect(nombrePeriodo("ayudantes", "2026-12-28", "2027-01-03")).toBe("Semana 28/12 al 03/01");
    expect(nombrePeriodo("promotoras", "2026-12-16", "2026-12-31")).toBe("2ª quincena (16 al 31/12)");
  });
});

describe("nombres", () => {
  it("prolijo", () => expect(nombreProlijo("  juan   PÉREZ ")).toBe("Juan Pérez"));
  const personas = [
    { id: "1", nombre: "Juan Pérez", connecteam: [] as string[] },
    { id: "2", nombre: "Ana María Gómez Ruiz", connecteam: [] },
    { id: "3", nombre: "Lucas Díaz", connecteam: ["Lucas Diaz 2"] },
    { id: "4", nombre: "Lucas Ferreyra", connecteam: [] },
  ];
  it("empareja el nombre de Connecteam", () => {
    expect(personaDeConnecteam("juan perez", personas)?.id).toBe("1");
    expect(personaDeConnecteam("Perez Juan", personas)?.id).toBe("1");
    expect(personaDeConnecteam("Ana Gomez", personas)?.id).toBe("2");
    expect(personaDeConnecteam("Lucas Diaz 2", personas)?.id).toBe("3");
    expect(personaDeConnecteam("Lucas", personas)).toBeNull();
    expect(personaDeConnecteam("Pedro Sosa", personas)).toBeNull();
  });
});

describe("reporte de Connecteam", () => {
  const enc = ["First name", "Last name", "Type", "Sub-job", "Start Date", "In", "Start - location", "End Date", "Out", "End - location", "Employee notes", "Manager notes", "Shift hours"];
  const hoja = {
    nombre: "All Employees",
    filas: [
      enc,
      ["Pedro", "Sin Turnos", null, null, null, null, null, null, null, null, null, null, null],
      ["Juan", "Pérez", "Trabajos varios", "No sub-job", 46383, "10:17", "Calle 1, Salta, Salta", 46383, "13:04", null, null, null, "02:47"],
      [null, null, "Trabajos varios", "No sub-job", 46382, "16:54", null, 46382, "16:54", null, null, null, null],
      [null, null, "Evento", "No sub-job", 46379, "17:16", null, 46379, "23:51", null, "Armado evento", null, "06:35"],
    ],
  };
  it("lee los turnos y arrastra el nombre", () => {
    const t = turnosDeReporte([{ nombre: "Juan Pérez", filas: [] }, hoja]);
    expect(t).toHaveLength(2);
    expect(t[0]).toMatchObject({ nombre: "Juan Pérez", fecha: "2026-12-27", entrada: "10:17", salida: "13:04", horas: 2.78 });
    expect(t[1]).toMatchObject({ fecha: "2026-12-23", nota: "Armado evento" });
    expect(sedeDeUbicacion(t[0].ubicacion)).toBe("salta");
    expect(sedeDeUbicacion(null)).toBe("tucuman");
  });
  it("avisa si no es el reporte", () => {
    expect(() => turnosDeReporte([{ nombre: "Hoja1", filas: [["Nombre", "Horas"]] }])).toThrow(/Connecteam/);
  });
});

describe("datos del personal", () => {
  it("lee las hojas de datos", () => {
    const p = personasDeExcel([
      { nombre: "Datos Ayudantes", filas: [["Nombre", "CUIL", "CBU", "Alias"], ["juan pérez", 20123456789, "0000003100000000000001", "juan.mp", "cuenta con deuda"], ["Banco: X", 1, null, null]] },
      { nombre: "Datos Promotoras ", filas: [["Nombre", "CUIL/DNI", "CBU", "Alias", "CBU 2", "Alias 2", "Tituar", "Telefono"], ["Ana Gómez", " 27-1-3 ", null, "ana", null, null, null, null, "SALTA"]] },
      { nombre: "Enero Tuc", filas: [["Semana"]] },
    ]);
    expect(p).toEqual([
      { nombre: "Juan Pérez", tipo: "ayudante", sede: "tucuman", cuil: "20-12345678-9", cbu: "0000003100000000000001", alias: "JUAN.MP", titular: null, telefono: null, nota: "cuenta con deuda" },
      { nombre: "Ana Gómez", tipo: "promotora", sede: "salta", cuil: "27-1-3", cbu: null, alias: "ANA", titular: null, telefono: null, nota: null },
    ]);
  });
});

describe("importes", () => {
  const precio = (id: string) => (id === "a" ? 6200 : 9300);
  const trabajos = [
    { persona_id: "a", horas: 8, presupuesto_id: null, destino: "activaciones" as const },
    { persona_id: "b", horas: 1, presupuesto_id: null },
    { persona_id: "a", horas: 6.5, presupuesto_id: "p1" },
    { persona_id: "b", horas: 2.5, presupuesto_id: "p1" },
  ];
  it("por persona y por presupuesto", () => {
    expect(importesPorPersona(trabajos, precio).get("a")).toEqual({ horas: 14.5, importe: 89900 });
    expect(importesPorPresupuesto(trabajos, precio).get("p1")).toEqual({ horas: 9, importe: 40300 + 23250 });
    expect(importesPorPresupuesto(trabajos, precio).get("activaciones|")).toEqual({ horas: 8, importe: 49600 });
    expect(importesPorPresupuesto(trabajos, precio).get("agencia")).toEqual({ horas: 1, importe: 9300 });
  });
  it("fijos, número y proveedor", () => {
    expect(horasExtraFijo(80, 81.5)).toBe(1.5);
    expect(horasExtraFijo(80, 70)).toBe(0);
    expect(numeroLiquidacion("2026", 52)).toBe("2026-00000052");
    expect(proveedorLiquidacion("promotoras", "salta")).toBe("LIQ PROMOTORAS SALTA");
  });
});

describe("estadoPeriodo", () => {
  it("paga lo fichado aunque falte imputar, y cuenta lo pagado", () => {
    const e = estadoPeriodo(
      [
        { id: "a", nombre: "Ana Prueba", precio: 6200, fichadas: 10, pago: null },
        { id: "b", nombre: "Beto Prueba", precio: 6200, fichadas: 4, pago: { fecha: "2026-01-05", con: "X", importe: 24800 } },
      ],
      [
        { persona_id: "a", horas: 6, presupuesto_id: null, destino: "activaciones" },
        { persona_id: "b", horas: 4, presupuesto_id: null },
      ],
    );
    expect(e.faltanImputar).toBe(4);
    expect(e.porPersona[0].importe).toBe(62000);
    expect(e.total).toBe(86800);
    expect(e.faltaPagar).toBe(62000);
  });
});

describe("fijos e imputación", () => {
  it("la clave de activaciones lleva el cliente", () => {
    expect(claveImputacion({ presupuesto_id: null, destino: "activaciones", cliente_id: "c1" })).toBe("activaciones|c1");
    expect(deClaveImputacion("activaciones|c1")).toEqual({ presupuesto_id: null, destino: "activaciones", cliente_id: "c1" });
    expect(deClaveImputacion("p9")).toEqual({ presupuesto_id: "p9", destino: null, cliente_id: null });
  });
  it("reparte las horas extras en proporción y sin perder centavos", () => {
    const r = repartirExtras(100, new Map([["a", { horas: 1 }], ["b", { horas: 2 }]]));
    expect(r.get("a")!.importe + r.get("b")!.importe).toBe(100);
    expect(r.get("a")!.importe).toBe(33.33);
    expect(repartirExtras(50, new Map()).get("agencia")!.importe).toBe(50);
  });
  it("un fijo no suma a lo que hay que pagar en la semana", () => {
    const e = estadoPeriodo([{ id: "f", nombre: "Fijo Prueba", precio: 9556, fichadas: 8, fijo: true, pago: null }], [{ persona_id: "f", horas: 8, presupuesto_id: "p" }]);
    expect(e.total).toBe(0);
    expect(e.faltanImputar).toBe(0);
    expect(e.porPersona[0].importe).toBe(76448);
  });
});

describe("formato de datos bancarios", () => {
  it("CUIL con guiones", () => {
    expect(formatoCuil("20123456789")).toBe("20-12345678-9");
    expect(formatoCuil("20.12345678.9")).toBe("20-12345678-9");
    expect(formatoCuil("12345678")).toBe("12345678");
    expect(formatoCuil(" ")).toBeNull();
  });
  it("CBU solo números (un alias en la columna queda igual)", () => {
    expect(formatoCbu("0110 1234 5678 9012 3456 78")).toBe("0110123456789012345678");
    expect(formatoCbu("juan.perez.mp")).toBe("juan.perez.mp");
  });
  it("alias en mayúsculas", () => {
    expect(formatoAlias(" juan.perez .mp ")).toBe("JUAN.PEREZ.MP");
  });
  it("teléfono: característica + número", () => {
    expect(formatoTelefono("0387 15 4123456")).toBe("387 4123456");
    expect(formatoTelefono("+54 9 381 412-3456")).toBe("381 4123456");
    expect(formatoTelefono("3874123456")).toBe("387 4123456");
    expect(formatoTelefono("11 1234-5678")).toBe("11 12345678");
    expect(formatoTelefono("3868 421234")).toBe("3868 421234");
    expect(formatoTelefono("4123456")).toBe("4123456");
  });
});

describe("sede según dónde fichó", () => {
  it("toma la mayoría de los turnos con ubicación", () => {
    expect(sedeDeTurnos(["Av. Belgrano 100, Salta", "Salta Capital", "San Miguel de Tucumán"])).toBe("salta");
    expect(sedeDeTurnos(["Tucumán", null, "Yerba Buena"])).toBe("tucuman");
    expect(sedeDeTurnos([null, ""])).toBeNull();
    expect(sedeDeTurnos(["Salta", "Tucumán"])).toBeNull();
  });
});

describe("cuenta de cada proveedor de la liquidación", () => {
  it("CMV BTL según tipo y sede", () => {
    expect(cuentaLiquidacion("LIQ AYUDANTES SALTA")?.subcuenta).toBe(1);
    expect(cuentaLiquidacion("LIQ AYUDANTES TUCUMAN")?.subcuenta).toBe(2);
    expect(cuentaLiquidacion("LIQ PROMOTORAS SALTA")?.subcuenta).toBe(5);
    expect(cuentaLiquidacion("LIQ PROMOTORAS TUCUMAN")?.subcuenta).toBe(6);
    expect(cuentaLiquidacion("HS EXTRAS AYUDANTES SALTA")).toEqual({ codigo: 70005, subcuenta: 1, nombre: "HS AYUDANTES - SALTA" });
    expect(cuentaLiquidacion("OTRO")).toBeNull();
  });
});
