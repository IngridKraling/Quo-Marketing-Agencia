import { describe, expect, it } from "vitest";
import { cuentasDeMovimientos, endpointCompra, cuerpoImportCompras, prefijoArea, proveedoresDeFacturas, type MovimientoSigma } from "./compras-sigma";

describe("compras ↔ Sigma", () => {
  const cuentas = new Map([
    ["pm", { codigo: 70007, subcuenta: 1 }],
    ["iibb", { codigo: 8013, subcuenta: 901 }],
  ]);
  const factura = {
    id: "f1",
    empresa: "0001",
    proveedor_sigma: "00031",
    tipo: "FA",
    numero: "00001-000000001",
    fecha: "2026-12-18",
    observaciones: "PLAN DE MEDIOS - CERVEZA NORTE - AGOSTO",
    items: [
      { cuenta_id: "pm", descripcion: "Pauta agosto", neto: 100, imp: "G21" },
      { cuenta_id: "iibb", descripcion: "", neto: 3, imp: "PIB" },
    ],
  };

  it("arma ImportCompras como la carga de Sigma", () => {
    const r = cuerpoImportCompras(factura, cuentas);
    expect(r).toEqual({
      ok: true,
      cuerpo: {
        id: "quo-compra-f1",
        endpoint: "Quo presupuestos",
        empresa: "0001",
        sucursal: "0001",
        categoria: "01",
        proveedorId: "00031",
        fechaFactura: "2026-12-18",
        total: 124,
        tipoComprobante: "F",
        codigoComprobante: "FA",
        numeroComprobante: "00001-000000001",
        observacion: "PLAN DE MEDIOS - CERVEZA NORTE - AGOSTO",
        contable: [
          { monto: 100, cuenta: "70007-1", tipoImpuesto: "G21", observacion: "Pauta agosto" },
          { monto: 3, cuenta: "8013-901", tipoImpuesto: "PIB" },
          { monto: 21, cuenta: "8008", tipoImpuesto: "I21" },
        ],
      },
    });
  });

  it("no manda lo que no cierra", () => {
    expect(cuerpoImportCompras({ ...factura, proveedor_sigma: null }, cuentas)).toMatchObject({ ok: false });
    expect(cuerpoImportCompras({ ...factura, items: [{ cuenta_id: null, descripcion: "", neto: 5, imp: "G21" }] }, cuentas)).toMatchObject({ ok: false });
    const nc = cuerpoImportCompras({ ...factura, tipo: "CC", items: [{ cuenta_id: "pm", descripcion: "", neto: 50, imp: "EXE" }] }, cuentas);
    expect(nc).toMatchObject({ ok: true, cuerpo: { tipoComprobante: "C", codigoComprobante: "CC", total: 50, contable: [{ monto: 50, cuenta: "70007-1", tipoImpuesto: "EXE" }] } });
  });

  it("trae las cuentas usadas en facturas de proveedores", () => {
    const mov = (cuentaContable: number, cuentaNombre: string, subCuenta: string | null, subCuentaNombre: string | null, debito = 10, comprobanteId = "PRFA"): MovimientoSigma => ({
      comprobanteId, cuentaContable, cuentaNombre, subCuenta, subCuentaNombre, debito,
    });
    const r = cuentasDeMovimientos([
      mov(70007, "CMV PROYECTOS ESPECIALES", "1", "PLAN DE MEDIOS"),
      mov(70007, "CMV PROYECTOS ESPECIALES", "1", "PLAN DE MEDIOS"),
      mov(72006, "ALQUILERES", "2", "DEPOSITO SALTA"),
      mov(72004, "COMBUSTIBLES Y LUBRICANTES", null, null),
      mov(8013, "PERCEPCIONES DE I.I.B.B. - COMPRAS", "924", "TUCUMAN"),
      mov(8008, "CREDITO FISCAL I.V.A.(COMPRAS)", null, null),
      mov(30000, "PROVEEDORES", "00031", "360 MEDIA SRL"),
      mov(70005, "CMV BTL", "19", "GRAFICA", 0),
      mov(70006, "CMV TRADE", "1", "CARTELERIA", 10, "GAST"),
    ]);
    expect(r).toEqual([
      { codigo: 8013, cuenta: "PERCEPCIONES DE I.I.B.B. - COMPRAS", subcuenta: 924, nombre: "TUCUMAN", prefijo: null },
      { codigo: 70007, cuenta: "CMV PROYECTOS ESPECIALES", subcuenta: 1, nombre: "PLAN DE MEDIOS", prefijo: "PE" },
      { codigo: 72004, cuenta: "COMBUSTIBLES Y LUBRICANTES", subcuenta: null, nombre: "COMBUSTIBLES Y LUBRICANTES", prefijo: "AG" },
      { codigo: 72006, cuenta: "ALQUILERES", subcuenta: 2, nombre: "DEPOSITO SALTA", prefijo: "AG" },
    ]);
    expect([prefijoArea(70006), prefijoArea(70005), prefijoArea(70002)]).toEqual(["TM", "BTL", "AG"]);
  });

  it("trae los proveedores de las facturas de compra", () => {
    expect(
      proveedoresDeFacturas([
        { proveedorId: "00031", proveedorNombre: "360 MEDIA", proveedorCuit: null, fechaFactura: "2025-01-01" },
        { proveedorId: "00031", proveedorNombre: "360 MEDIA SRL", proveedorCuit: "30-1", fechaFactura: "2026-01-01" },
        { proveedorId: "00092", proveedorNombre: "VIA CARGO  SA", proveedorCuit: "", fechaFactura: "2026-01-01" },
      ]),
    ).toEqual([
      { sigma_id: "00031", nombre: "360 MEDIA SRL", cuit: "30-1" },
      { sigma_id: "00092", nombre: "VIA CARGO  SA", cuit: null },
    ]);
  });
  it("el endpoint dice quién la mandó", () => {
    expect(endpointCompra("INGRID")).toBe("Quo presupuestos · INGRID");
    expect(endpointCompra("  ")).toBe("Quo presupuestos");
    expect(endpointCompra("x".repeat(80)).length).toBe(60);
    const r = cuerpoImportCompras(factura, cuentas, "INGRID");
    expect(r.ok && r.cuerpo.endpoint).toBe("Quo presupuestos · INGRID");
  });
});
