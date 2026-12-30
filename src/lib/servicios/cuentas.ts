import "server-only";
import { createClient } from "@/lib/supabase/server";
import { sigmaRequest } from "@/lib/sigma/client";
import { cuentasClientes, cuentasProveedores, type FacturaCompraPendiente, type FacturaImpaga } from "@/lib/sigma/cuentas";
import { numeroDeFc } from "@/lib/sigma/ventas";
import { hoy } from "@/lib/formato";

/** Estado de cuenta de clientes y proveedores, leído en el momento de Sigma. */
export async function datosCuentas() {
  const supabase = await createClient();
  const dia = hoy();
  const [impagas, pendientes, filasFc, compras, fuera, razonesSociales] = await Promise.all([
    sigmaRequest<FacturaImpaga[]>("ExportFacturas", { query: { estado: "impagas", empresa: "0001" } }),
    sigmaRequest<FacturaCompraPendiente[]>("ExportFacturasCompra", { query: { estado: "pendiente", empresa: "0001,0003", items: "S" } }),
    supabase.from("presupuesto_facturas").select("fc_numero, presupuestos!inner(id, codigo, titulo, clientes(id, sigma_cliente_id))").not("fc_numero", "is", null),
    supabase.from("facturas_compra").select("proveedor_sigma").not("proveedor_sigma", "is", null),
    // Si todavía no se corrió el SQL, no hay ocultos.
    supabase.from("proveedores").select("sigma_id").eq("fuera_agencia", true),
    // Razones sociales de Sigma agrupadas en un cliente de la agencia (ej. Gemsa → ROMAR).
    supabase.from("clientes").select("sigma_cliente_id, grupo_id").not("grupo_id", "is", null).not("sigma_cliente_id", "is", null),
  ]);
  type P = { id: string; codigo: string | null; titulo: string; clientes: { id: string; sigma_cliente_id: string | null } | null };
  const seis = (c: string) => c.trim().padStart(6, "0");
  const grupoDe = new Map(((razonesSociales.error ? [] : razonesSociales.data) ?? []).map((c) => [seis(c.sigma_cliente_id as string), c.grupo_id as string]));
  const presus = (filasFc.data ?? []).map((f) => ({ n: numeroDeFc(f.fc_numero as string), p: f.presupuestos as unknown as P }));
  const presupuestoDe = (clienteId: string, numero: number) => {
    const x = presus.find(
      (y) => y.n === numero && (seis(y.p.clientes?.sigma_cliente_id ?? "") === clienteId || (!!y.p.clientes && grupoDe.get(clienteId) === y.p.clientes.id)),
    );
    return x ? { id: x.p.id, codigo: x.p.codigo, titulo: x.p.titulo } : null;
  };
  const p5 = (s: string) => s.trim().padStart(5, "0");
  const cargados = new Set((compras.data ?? []).map((c) => p5(c.proveedor_sigma as string)));
  const ocultos = new Set(((fuera.error ? [] : fuera.data) ?? []).map((p) => p5(p.sigma_id as string)));
  return {
    hoy: dia,
    clientes: cuentasClientes(impagas ?? [], dia, presupuestoDe),
    proveedores: cuentasProveedores(pendientes ?? [], dia, cargados, ocultos),
  };
}
