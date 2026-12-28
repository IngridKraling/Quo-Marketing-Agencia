import { describe, expect, it } from "vitest";
import { calcularPendientes, colorCobranza, type PendCompra, type PendFactura, type PendPpto } from "./pendientes";

const HOY = "2026-12-16";
const ppto = (x: Partial<PendPpto>): PendPpto => ({
  id: "p", codigo: "X", titulo: "T", cliente: "CCU", marca: null, estado: "aprobado", venta: 1000,
  aprobadoAt: "2026-12-01", fechaEnvio: null, fechaEvento: null, fechaCertificacion: null, ...x,
});
const fac = (x: Partial<PendFactura>): PendFactura => ({
  id: "f", presupuestoId: "p", orden: 0, partes: 1, importe: 1000, oc: null, fc: null, ocPedidos: [], pagada: false, periodo: null, fechaFc: null, ...x,
});

describe("para facturar", () => {
  const pptos = [ppto({ id: "a" }), ppto({ id: "b" }), ppto({ id: "c" }), ppto({ id: "d" }), ppto({ id: "e", estado: "enviado" })];
  const facturas = [
    fac({ id: "fa", presupuestoId: "a" }),
    fac({ id: "fb", presupuestoId: "b", ocPedidos: ["2026-12-12", "2026-12-01", "2026-12-05"] }),
    fac({ id: "fc", presupuestoId: "c", ocPedidos: ["2026-12-15"] }),
    fac({ id: "fd", presupuestoId: "d", oc: "4500123" }),
    fac({ id: "fe", presupuestoId: "e" }), // no aprobado: no cuenta
    fac({ id: "ff", presupuestoId: "a", fc: "FA 1" }), // ya facturada: no cuenta acá
  ];
  const r = calcularPendientes(pptos, facturas, HOY);
  it("separa: falta pedir la OC / esperando la OC / con OC falta facturar", () => {
    expect(r.pedirOC.map((x) => x.f.id)).toEqual(["fa"]);
    expect(r.esperandoOC.map((x) => x.f.id)).toEqual(["fb", "fc"]);
    expect(r.facturar.map((x) => x.f.id)).toEqual(["fd"]);
    expect(r.totales.paraFacturar).toBe(4);
  });
  it("cuenta los pedidos, último y primero, y avisa la demora del cliente", () => {
    const b = r.esperandoOC[0];
    expect(b.pedidos).toEqual(["2026-12-01", "2026-12-05", "2026-12-12"]);
    expect([b.desdeUltimo, b.desdePrimero]).toEqual([4, 15]);
    expect(b.alerta).toBe("normal");
    expect(r.esperandoOC[1].alerta).toBe("normal");
    const demorada = calcularPendientes(pptos, [fac({ presupuestoId: "b", ocPedidos: ["2026-11-20"] })], HOY).esperandoOC[0];
    expect(demorada.alerta).toBe("rojo");
    const volverAPedir = calcularPendientes(pptos, [fac({ presupuestoId: "b", ocPedidos: ["2026-12-08"] })], HOY).esperandoOC[0];
    expect(volverAPedir.alerta).toBe("ambar");
  });
});

describe("sin respuesta, no ejecutados y cobranzas", () => {
  it("enviados de 7 días o más, y eventos próximos sin aprobar", () => {
    const r = calcularPendientes(
      [
        ppto({ id: "viejo", estado: "enviado", fechaEnvio: "2026-12-05" }),
        ppto({ id: "nuevo", estado: "enviado", fechaEnvio: "2026-12-14" }),
        ppto({ id: "evento", estado: "borrador", fechaEvento: "2026-12-19" }),
        ppto({ id: "lejos", estado: "borrador", fechaEvento: "2027-01-30" }),
      ],
      [],
      HOY,
    );
    expect(r.sinRespuesta.map((x) => [x.p.id, x.dias, x.eventoEnDias])).toEqual([["evento", null, 3], ["viejo", 11, null]]);
  });
  it("no ejecutados: evento pasado sin finalizar, o sin fecha y aprobado hace más de 30 días", () => {
    const r = calcularPendientes(
      [
        ppto({ id: "pasado", estado: "en_ejecucion", fechaEvento: "2026-11-28" }),
        ppto({ id: "futuro", fechaEvento: "2026-12-30" }),
        ppto({ id: "finalizado", estado: "finalizado", fechaEvento: "2026-11-01" }),
        ppto({ id: "sinFecha", aprobadoAt: "2026-11-01" }),
        ppto({ id: "sinFechaReciente", aprobadoAt: "2026-12-10" }),
      ],
      [],
      HOY,
    );
    expect(r.noEjecutados.map((x) => x.p.id)).toEqual(["sinFecha", "pasado"]);
  });
  it("no ejecutados: una campaña (orden de publicidad) cuenta recién después de su último día", () => {
    const r = calcularPendientes(
      [
        ppto({ id: "enCurso", fechaEvento: "2026-11-01", fechaFin: "2026-12-31" }),
        ppto({ id: "terminada", fechaEvento: "2026-10-01", fechaFin: "2026-11-30" }),
      ],
      [],
      HOY,
    );
    expect(r.noEjecutados.map((x) => x.p.id)).toEqual(["terminada"]);
  });
  it("cobranzas: días desde la FC (o el mes) y color", () => {
    const r = calcularPendientes(
      [ppto({ id: "a" })],
      [
        fac({ id: "x", presupuestoId: "a", fc: "FA 1", fechaFc: "2026-10-31" }),
        fac({ id: "y", presupuestoId: "a", fc: "FA 2", periodo: "2026-11" }),
        fac({ id: "z", presupuestoId: "a", fc: "FA 3", fechaFc: "2026-12-10" }),
        fac({ id: "w", presupuestoId: "a", fc: "FA 4", fechaFc: "2026-10-01", pagada: true }),
      ],
      HOY,
    );
    expect(r.cobranzas.map((x) => [x.f.id, x.dias, x.color])).toEqual([["x", 46, "rojo"], ["y", 45, "rojo"], ["z", 6, "verde"]]);
    expect([colorCobranza(29), colorCobranza(30), colorCobranza(44), colorCobranza(45)]).toEqual(["verde", "ambar", "ambar", "rojo"]);
  });
});

describe("FC sin enviar", () => {
  it("facturas con FC que todavía no se mandaron, de la más vieja a la más nueva", () => {
    const r = calcularPendientes(
      [ppto({ id: "a" })],
      [
        fac({ id: "x", presupuestoId: "a", fc: "FA 1", fechaFc: "2026-12-10" }),
        fac({ id: "y", presupuestoId: "a", fc: "FA 2", fechaFc: "2026-12-01" }),
        fac({ id: "z", presupuestoId: "a", fc: "FA 3", fechaFc: "2026-12-01", fcEnviada: true }),
        fac({ id: "w", presupuestoId: "a" }), // sin FC: no va acá
      ],
      HOY,
    );
    expect(r.sinEnviar.map((x) => [x.f.id, x.dias])).toEqual([["y", 15], ["x", 6]]);
    expect(r.totales.sinEnviar).toBe(2);
  });
});

describe("documentos sin terminar", () => {
  it("lista los documentos editados sin descargar, del más viejo al más nuevo", () => {
    const r = calcularPendientes(
      [ppto({ id: "a", documentoSinTerminar: "2026-12-09" }), ppto({ id: "b", documentoSinTerminar: "2026-12-01" }), ppto({ id: "c" })],
      [],
      "2026-12-11",
    );
    expect(r.documentos.map((x) => [x.p.id, x.dias])).toEqual([["b", 10], ["a", 2]]);
    expect(r.totales.documentos).toBe(2);
    expect(r.total).toBeGreaterThanOrEqual(2);
  });
});

describe("compras en pendientes", () => {
  const compra = (x: Partial<PendCompra>): PendCompra => ({ id: "c", proveedor: "Imprenta", numero: "A 1", fecha: "2026-12-01", total: 100, items: 2, sinAsignar: 0, cuotas: [], ...x });
  it("muestra las compras con ítems sin asignar y las cuotas vencidas o por vencer en 7 días", () => {
    const r = calcularPendientes([], [], "2026-12-18", [
      compra({ id: "a", sinAsignar: 1 }),
      compra({
        id: "b",
        cuotas: [
          { id: "q1", numero: 1, vencimiento: "2026-12-16", importe: 50, pagada: false },
          { id: "q2", numero: 2, vencimiento: "2026-12-25", importe: 30, pagada: false },
          { id: "q3", numero: 3, vencimiento: "2026-12-26", importe: 20, pagada: false },
          { id: "q4", numero: 4, vencimiento: "2026-12-10", importe: 99, pagada: true },
        ],
      }),
    ]);
    expect(r.comprasSinAsignar.map((c) => c.id)).toEqual(["a"]);
    expect(r.pagos.map((x) => [x.q.id, x.dias])).toEqual([["q1", -2], ["q2", 7]]);
    expect(r.totales.pagosImporte).toBe(80);
    expect(r.total).toBe(3);
  });
});

describe("costos sin cerrar", () => {
  it("avisa los aprobados con evento hace más de 30 días y sin cerrar", () => {
    const pptos = [
      ppto({ id: "viejo", fechaEvento: "2026-11-01" }),
      ppto({ id: "cerrado", fechaEvento: "2026-11-01", costosCerrados: true }),
      ppto({ id: "reciente", fechaEvento: "2026-12-01" }),
      ppto({ id: "borrador", estado: "borrador", fechaEvento: "2026-10-01" }),
      ppto({ id: "facturado", estado: "facturado", fechaEvento: "2026-10-01" }),
    ];
    const r = calcularPendientes(pptos, [], HOY);
    expect(r.costosSinCerrar.map((x) => x.p.id)).toEqual(["facturado", "viejo"]);
  });
});
