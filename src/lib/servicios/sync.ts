import "server-only";
import type { SupabaseClient } from "@supabase/supabase-js";
import { sigmaExportAll, sigmaRequest } from "@/lib/sigma/client";
import { EMPRESAS, sumarMeses } from "@/lib/compras";
import { proveedoresDeFacturas, type FacturaCompraSigma } from "@/lib/compras-sigma";
import { hoy } from "@/lib/formato";
import { buscarParecido } from "@/lib/proveedores-sigma";
import type { SigmaCliente } from "@/lib/sigma/types";
import { listarTimeClocks, listarTurnos } from "@/lib/connecteam/client";

/** Trae los clientes activos de Sigma y los inserta/actualiza por sigma_cliente_id. */
export async function sincronizarClientesSigma(db: SupabaseClient) {
  const clientes = await sigmaExportAll<SigmaCliente>("ExportClientes");
  const ahora = new Date().toISOString();
  const filas = clientes.map((c) => ({
    sigma_cliente_id: c.id,
    nombre: c.nombre,
    tipo_documento: c.tipoDocumento,
    numero_documento: c.numeroDocumento,
    condicion_iva: c.condicionIva,
    email: c.eMail,
    activo: !c.suspendido && !c.desactivado,
    sigma_vendedor: c.vendedorPredeterminado,
    sigma_condicion_venta:
      c.vendedores?.find((v) => v.vendedor === c.vendedorPredeterminado)?.condicionVenta ??
      c.vendedores?.[0]?.condicionVenta ??
      null,
    sigma_sincronizado_at: ahora,
  }));
  // sigma_tipo_iva no viene en ExportClientes (trae la descripción); se completa a mano.
  for (let i = 0; i < filas.length; i += 500) {
    const { error } = await db.from("clientes").upsert(filas.slice(i, i + 500), { onConflict: "sigma_cliente_id" });
    if (error) throw new Error(`Supabase clientes: ${error.message}`);
  }
  return filas.length;
}

/**
 * Trae de Sigma los proveedores de las facturas de compra de los últimos 2 años (empresas 0001 y 0003) al Catálogo.
 * Los que ya están vinculados se actualizan; los cargados a mano se unen con el de Sigma si el nombre es claramente
 * el mismo (y toman el nombre de Sigma); el resto entra nuevo. Devuelve los cargados a mano que quedaron sin unir.
 */
export async function sincronizarProveedoresSigma(db: SupabaseClient) {
  const hta = hoy();
  const fcs = await sigmaRequest<FacturaCompraSigma[]>("ExportFacturasCompra", {
    query: { dde: sumarMeses(hta, -24), hta, empresa: EMPRESAS.map((e) => e.id).join(",") },
  });
  const deSigma = proveedoresDeFacturas(fcs ?? []);
  const { data: actuales, error } = await db.from("proveedores").select("id, nombre, sigma_id");
  if (error) throw new Error(`Supabase proveedores: ${error.message}`);

  const vinculados = new Set((actuales ?? []).map((p) => p.sigma_id as string | null).filter(Boolean));
  const libres = (actuales ?? []).filter((p) => !p.sigma_id);
  const nuevosSigma = deSigma.filter((p) => !vinculados.has(p.sigma_id));
  // A mano → Sigma, solo si el de Sigma es inequívoco y no lo reclama otro.
  const uniones = new Map<string, string>();
  for (const v of libres) {
    const s = buscarParecido(v.nombre as string, nuevosSigma);
    if (s && ![...uniones.values()].includes(s.sigma_id)) uniones.set(v.id as string, s.sigma_id);
  }
  const porSigma = new Map(deSigma.map((p) => [p.sigma_id, p]));
  for (const [id, sigmaId] of uniones) {
    const s = porSigma.get(sigmaId)!;
    const { error: e } = await db.from("proveedores").update({ sigma_id: s.sigma_id, cuit: s.cuit, nombre: s.nombre, activo: true }).eq("id", id);
    if (e) throw new Error(`No se pudo unir ${s.nombre}: ${e.message}`);
  }
  // Los ya vinculados se actualizan y los demás entran nuevos (por sigma_id).
  const unidos = new Set(uniones.values());
  const filas = deSigma.filter((p) => !unidos.has(p.sigma_id)).map((p) => ({ sigma_id: p.sigma_id, nombre: p.nombre, cuit: p.cuit }));
  // Un nombre que ya usa uno cargado a mano (sin unir) no se puede repetir: se le agrega el código.
  const nombresLibres = new Set(libres.filter((p) => !uniones.has(p.id as string)).map((p) => String(p.nombre).toLowerCase()));
  // Lo mismo si Sigma tiene dos proveedores con el mismo nombre.
  const vistos = new Map<string, number>();
  for (const f of filas) vistos.set(f.nombre.toLowerCase(), (vistos.get(f.nombre.toLowerCase()) ?? 0) + 1);
  for (const f of filas) if (nombresLibres.has(f.nombre.toLowerCase()) || vistos.get(f.nombre.toLowerCase())! > 1) f.nombre = `${f.nombre} (${f.sigma_id})`;
  for (let i = 0; i < filas.length; i += 500) {
    const { error: e } = await db.from("proveedores").upsert(filas.slice(i, i + 500), { onConflict: "sigma_id" });
    if (e) throw new Error(`Supabase proveedores: ${e.message}`);
  }
  const sinUnir = libres.filter((p) => !uniones.has(p.id as string)).map((p) => p.nombre as string);
  return { traidos: deSigma.length, unidos: uniones.size, sinUnir };
}

/**
 * Trae los turnos de todos los time clocks de Connecteam en el rango y los guarda.
 * Vincula miembro (por connecteam_user_id) y presupuesto (por connecteam_job_id).
 */
export async function sincronizarHorasConnecteam(db: SupabaseClient, desde: string, hasta: string) {
  const [{ data: miembros }, { data: presupuestos }] = await Promise.all([
    db.from("miembros").select("id, connecteam_user_id").not("connecteam_user_id", "is", null),
    db.from("presupuestos").select("id, connecteam_job_id").not("connecteam_job_id", "is", null),
  ]);
  const miembroPorUser = new Map((miembros ?? []).map((m) => [Number(m.connecteam_user_id), m.id as string]));
  const presupuestoPorJob = new Map((presupuestos ?? []).map((p) => [String(p.connecteam_job_id), p.id as string]));

  const clocks = await listarTimeClocks();
  let total = 0;
  for (const clock of clocks) {
    const turnos = await listarTurnos(clock.id, desde, hasta);
    const filas = turnos.map((t) => ({
      connecteam_activity_id: t.activityId,
      connecteam_user_id: t.userId,
      miembro_id: miembroPorUser.get(t.userId) ?? null,
      connecteam_job_id: t.jobId,
      presupuesto_id: t.jobId ? (presupuestoPorJob.get(t.jobId) ?? null) : null,
      inicio: t.inicio.toISOString(),
      fin: t.fin?.toISOString() ?? null,
      horas: t.horas,
      sincronizado_at: new Date().toISOString(),
    }));
    if (filas.length) {
      const { error } = await db.from("horas_reales").upsert(filas, { onConflict: "connecteam_activity_id" });
      if (error) throw new Error(`Supabase horas_reales: ${error.message}`);
    }
    total += filas.length;
  }
  return total;
}
