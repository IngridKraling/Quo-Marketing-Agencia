import { describe, expect, it } from "vitest";
import { claveComprobante, comprasPagadasEnSigma, cuentasClientes, cuentasProveedores, type FacturaCompraPendiente, type FacturaImpaga } from "./cuentas";

const HOY = "2026-12-29";
const fv = (x: Partial<FacturaImpaga>): FacturaImpaga => ({
  id: 1, fecha: "2026-12-01", comprobanteCodigo: "FA5", comprobanteNumero: "00001384", comprobanteTipo: "F", letra: "A", empresa: "0001",
  puntoVenta: 1, clienteId: "007007", clienteNombre: "Cliente Uno", subtotal: 1000, totalComprobante: 1210, estado: "impaga", pendientePago: 1210, ...x,
});
const fc = (x: Partial<FacturaCompraPendiente>): FacturaCompraPendiente => ({
  id: 1, empresa: "0001", fechaFactura: "2026-12-01", fechaVencimiento: "2026-12-20", comprobanteTipo: "FACTURA", comprobanteLetra: "A",
  comprobanteNumero: "0001-0000000010", proveedorId: "00031", proveedorNombre: "Imprenta", total: 500, pendiente: 500, estado: "pendiente", items: null, ...x,
});

describe("estado de cuenta", () => {
  it("clientes: solo la agencia, por tramo de días", () => {
    const r = cuentasClientes([fv({ id: 1, fecha: "2026-11-01" }), fv({ id: 2, fecha: "2026-12-20" }), fv({ id: 3, comprobanteCodigo: "FA9" }), fv({ id: 4, pendientePago: 0 })], HOY);
    expect(r.cantidad).toBe(2);
    expect(r.rojo).toBe(1210);
    expect(r.verde).toBe(1210);
    expect(r.filas[0].masVieja).toBe(58);
  });
  it("proveedores: sin los de mercadería, con los ocultos aparte", () => {
    const r = cuentasProveedores(
      [
        fc({ id: 1 }),
        fc({ id: 2, proveedorId: "00099", proveedorNombre: "Perfumes", items: [{ articuloId: "BU0389" }] }),
        fc({ id: 3, proveedorId: "00050", empresa: "0003" }),
        fc({ id: 6, proveedorId: "00080", empresa: "0003", items: [{ articuloId: "GL58002" }] }),
        fc({ id: 4, proveedorId: "00060", empresa: "0002" }),
        fc({ id: 5, proveedorId: "00070" }),
      ],
      HOY,
      new Set(),
      new Set(["00070"]),
    );
    expect(r.filas.map((f) => f.proveedorId).sort()).toEqual(["00031", "00050"]);
    expect(r.ocultos.map((f) => f.proveedorId)).toEqual(["00070"]);
    expect(r.vencido).toBe(1000);
  });
  it("compras pagadas en Sigma", () => {
    expect(claveComprobante("0001-00000010")).toBe("1-10");
    const app = [
      { id: "a", empresa: "0001", proveedorSigma: "31", numero: "0001-00000010", cuotasSinPagar: ["q1"] },
      { id: "b", empresa: "0001", proveedorSigma: "31", numero: "0001-00000011", cuotasSinPagar: ["q2"] },
    ];
    const sigma = [fc({ estado: "pagada", pendiente: 0 }), fc({ comprobanteNumero: "0001-0000000011" })];
    expect(comprasPagadasEnSigma(app, sigma)).toEqual(["a"]);
  });
});
