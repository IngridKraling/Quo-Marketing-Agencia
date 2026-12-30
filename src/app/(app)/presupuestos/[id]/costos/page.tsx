import Link from "next/link";
import { notFound } from "next/navigation";
import { Suspense } from "react";
import { eliminarFactura } from "@/app/actions";
import { CerrarCostos } from "@/components/cerrar-costos";
import { EditorCostos, type FilaCosto } from "@/components/editor-costos";
import { EstadoResultados, type CompraImputada } from "@/components/estado-resultados";
import { FormAccion } from "@/components/form-accion";
import { createClient } from "@/lib/supabase/server";
import { costoPersonal } from "@/lib/servicios/costo-personal";
import { SugerenciaFcSola } from "@/components/sugerencia-sigma";
import { ETIQUETA_ESTADO, costoLinea, costoReal, estaCongelado, lineaDesdeFila, numONull, paramsDeArea, resumenPresupuesto, type Estado } from "@/lib/presupuesto-calc";
import { catalogo } from "@/lib/servicios/datos";
import { fecha, pesos } from "@/lib/formato";
import { signo } from "@/lib/compras";
import { textoHoras } from "@/lib/personal";
import { personalDePresupuesto } from "@/lib/servicios/personal";
import { AyudaLinea } from "@/components/ayuda";

export default function Page({ params }: PageProps<"/presupuestos/[id]/costos">) {
  return (
    <Suspense fallback={<p className="text-sm text-zinc-500">Cargando…</p>}>
      <Contenido params={params} />
    </Suspense>
  );
}

type Fila = Parameters<typeof lineaDesdeFila>[0] & Record<string, unknown> & { id: string; orden: number; concepto: string };

async function Contenido({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const supabase = await createClient();
  const [{ data: p }, cat, { data: facturas }, compras, ventas, personal] = await Promise.all([
    supabase.from("presupuestos").select("*, presupuesto_lineas(*)").eq("id", id).maybeSingle(),
    catalogo(),
    supabase.from("facturacion").select("*").eq("presupuesto_id", id).order("fecha"),
    // Si todavía no se corrió el SQL de Compras, no hay estado de resultados (no rompe la página).
    supabase.from("facturas_compra_items").select("*, facturas_compra(id, proveedor_nombre, tipo, numero, fecha)").eq("presupuesto_id", id),
    supabase.from("presupuesto_facturas").select("*").eq("presupuesto_id", id).order("orden"),
    personalDePresupuesto(id),
  ]);
  const cp = await costoPersonal(supabase, [id]);
  if (!p) notFound();

  const filas = (p.presupuesto_lineas as Fila[]).sort((a, b) => Number(!a.presupuestada) - Number(!b.presupuestada) || a.orden - b.orden);
  const paramsArea = paramsDeArea(cat.parametros, cat.tramos, p.area_id, p.markup_tramo_fijo);
  const resumen = resumenPresupuesto(filas.map(lineaDesdeFila), cat.rubros, paramsArea);
  const s = (v: unknown) => (v == null ? null : String(v));
  const imputadas: CompraImputada[] = (compras.error ? [] : compras.data).map((c) => {
    const fc = c.facturas_compra as unknown as { id: string; proveedor_nombre: string; tipo: string; numero: string; fecha: string };
    // Las notas de crédito restan.
    return { facturaId: fc.id, proveedor: fc.proveedor_nombre, numero: `${fc.tipo} ${fc.numero}`, fecha: fc.fecha, descripcion: c.descripcion, neto: signo(fc.tipo) * Number(c.neto), lineaId: c.linea_id, todo: !!c.todo_presupuesto,
      // Las de la liquidación de personal van al rubro Personal.
      rubro: !c.linea_id && c.cuenta_id && cp.cuentasPersonal.has(c.cuenta_id) ? cp.rubroPersonal : null };
  }).sort((a, b) => a.fecha.localeCompare(b.fecha));
  // Horas de personal ya imputadas pero todavía sin factura: cuentan desde ya (estimado).
  const estimadoPersonal = cp.estimado.get(id) ?? 0;
  if (estimadoPersonal > 0) {
    imputadas.push({ facturaId: "", proveedor: "Personal", numero: "sin factura todavía", fecha: "", descripcion: "Horas imputadas (horas × precio, estimado)", neto: estimadoPersonal, lineaId: null, rubro: cp.rubroPersonal, estimado: true });
  }
  const conFc = (ventas.data ?? []).filter((v) => v.fc_numero?.trim());
  const filasFc = (ventas.data ?? []).map((v) => ({
    id: v.id as string,
    oc: (v.oc_numero as string | null)?.trim() ?? "",
    fc: (v.fc_numero as string | null)?.trim() ?? "",
    fechaFc: (v.fecha_fc as string | null) ?? null,
    importe: Number(v.importe_neto),
    pagada: !!v.pagada,
    fechaCobro: (v.fecha_cobro as string | null) ?? null,
  }));
  const totalFc = filasFc.filter((f) => f.fc).reduce((t, f) => t + f.importe, 0);
  const ventaReal = conFc.length ? conFc.reduce((t, v) => t + Number(v.importe_neto), 0) : null;
  // Lo mismo para los dos cuadros (Resultado arriba y Estado de resultados abajo): facturas de compra, si no lo cargado a mano.
  const lineasEerr = filas.map((f) => {
    const l = lineaDesdeFila(f);
    return { id: f.id, rubroId: f.rubro_id, concepto: f.concepto, costo: f.presupuestada === false ? 0 : costoLinea(l), manual: costoReal(l) };
  });

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div>
          <h1 className="flex flex-wrap items-center gap-2 text-xl font-semibold">
            Costos reales · {p.codigo}
            {p.costos_cerrados_at && <span className="rounded-full bg-zinc-900 px-2 py-0.5 text-xs font-medium text-white">🔒 Costos cerrados</span>}
          </h1>
          <p className="text-sm text-zinc-500">{p.titulo} · {ETIQUETA_ESTADO[p.estado as Estado]} · versión {p.version}</p>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          {estaCongelado(p.estado as Estado) && "costos_cerrados_at" in p && <CerrarCostos id={id} codigo={p.codigo} cerrado={!!p.costos_cerrados_at} />}
          <Link className="btn-sec" href={`/presupuestos/${id}`}>Volver al presupuesto</Link>
        </div>
      </div>

      {p.costos_cerrados_at ? (
        <p className="rounded-md bg-zinc-100 px-3 py-2 text-sm text-zinc-700">
          🔒 Costos cerrados el {fecha(String(p.costos_cerrados_at).slice(0, 10))}. No se le pueden cargar más costos. Si llegó una factura tarde, tocá «Reabrir costos».
        </p>
      ) : (
        estaCongelado(p.estado as Estado) && (
          <AyudaLinea texto="Cuando ya estén cargadas todas las facturas, cerrá los costos: el presupuesto deja de aparecer para imputar en Compras y Personal." />
        )
      )}

      {!estaCongelado(p.estado as Estado) && (
        <p className="rounded-md bg-amber-50 px-3 py-2 text-sm text-amber-900">
          Este presupuesto todavía no está aprobado: los costos reales se cargan normalmente después de aprobarlo.
        </p>
      )}



      <EditorCostos
        presupuestoId={id}
        rubros={cat.rubros}
        compras={imputadas.map((c) => ({ neto: c.neto, linea_id: c.lineaId, todo: c.todo, rubro: c.rubro }))}
        ventaReal={ventaReal}
        ventaPresupuestada={resumen.venta}
        impuestosPresupuestados={resumen.impuestos}
        filasIniciales={filas.map(
          (f): FilaCosto => ({
            id: f.id,
            presupuestada: f.presupuestada,
            rubro_id: f.rubro_id,
            concepto: f.concepto,
            proveedor: s(f.proveedor),
            precio_unitario: numONull(f.precio_unitario),
            cantidad: numONull(f.cantidad),
            horas: numONull(f.horas),
            dias: numONull(f.dias),
            cotizacion_total: numONull(f.cotizacion_total as string | null),
            venta_fija: !!f.venta_fija,
            real_igual: !!f.real_igual,
            real_precio: numONull(f.real_precio),
            real_cantidad: numONull(f.real_cantidad),
            real_horas: numONull(f.real_horas),
            real_dias: numONull(f.real_dias),
            real_monto: numONull(f.real_monto),
            real_fuente: (f.real_fuente as FilaCosto["real_fuente"]) ?? null,
            real_comprobante: s(f.real_comprobante),
            real_fecha: s(f.real_fecha),
            real_observaciones: s(f.real_observaciones),
          }),
        )}
      />

      {personal && (personal.ayudantes.horas > 0 || personal.promotoras.horas > 0) && (
        <section className="card space-y-1 text-sm">
          <h2 className="font-medium">Horas de personal imputadas</h2>
          {(["ayudantes", "promotoras"] as const).map((c) =>
            personal[c].horas > 0 ? (
              <p key={c} className="flex justify-between gap-2">
                <span className="capitalize">{c}</span>
                <span>
                  <b>{textoHoras(personal[c].horas)}</b> · {pesos(personal[c].costo)}
                </span>
              </p>
            ) : null,
          )}
          <AyudaLinea texto="Lo cargado en Personal. Ya cuenta en el costo real (rubro Personal): hasta que se manda la factura de la semana o quincena, como estimado (horas × precio)." />
        </section>
      )}

      {!compras.error && (
        <EstadoResultados
          rubros={cat.rubros}
          lineas={lineasEerr}
          compras={imputadas}
          ventaPresupuestada={resumen.venta}
          ventaReal={ventaReal}
          impuestosPresupuestados={resumen.impuestos}
        />
      )}

      <section className="card space-y-3">
        <div>
          <h2 className="font-medium">Facturación del proyecto</h2>
          <p className="text-sm text-zinc-500">
            Es lo mismo que la página <b>Facturación</b>: la OC y la FC se cargan allá (la FC se sugiere sola desde Sigma) y aparecen acá.
          </p>
        </div>
        {filasFc.length > 0 ? (
          <div className="overflow-x-auto">
            <table className="w-full min-w-[640px] text-sm">
              <thead><tr><th className="th">OC</th><th className="th">FC</th><th className="th">Fecha FC</th><th className="th text-right">Monto neto</th><th className="th">Estado</th></tr></thead>
              <tbody>
                {filasFc.map((f) => (
                  <tr key={f.id}>
                    <td className="td">{f.oc || "—"}</td>
                    <td className="td">{f.fc || <><span className="italic text-zinc-400">falta FC</span><SugerenciaFcSola filaId={f.id} importe={f.importe} /></>}</td>
                    <td className="td">{f.fechaFc ? fecha(f.fechaFc) : ""}</td>
                    <td className="td text-right tabular-nums">{pesos(f.importe)}</td>
                    <td className="td">
                      {!f.fc ? (
                        <span className="rounded-full bg-zinc-100 px-2 py-0.5 text-xs text-zinc-600">Falta facturar</span>
                      ) : f.pagada ? (
                        <span className="rounded-full bg-green-100 px-2 py-0.5 text-xs text-green-800">Cobrada{f.fechaCobro ? ` ${fecha(f.fechaCobro)}` : ""}</span>
                      ) : (
                        <span className="rounded-full bg-amber-100 px-2 py-0.5 text-xs text-amber-900">Sin cobrar</span>
                      )}
                    </td>
                  </tr>
                ))}
                <tr className="font-semibold">
                  <td className="td" colSpan={3}>Total facturado</td>
                  <td className="td text-right tabular-nums">{pesos(totalFc)}</td>
                  <td className="td font-normal text-zinc-600">
                    de {pesos(resumen.venta)}
                    {resumen.venta - totalFc > 0.5 && <> · falta <b>{pesos(resumen.venta - totalFc)}</b></>}
                  </td>
                </tr>
              </tbody>
            </table>
          </div>
        ) : (
          <p className="text-sm text-zinc-500">Todavía no tiene filas en Facturación.</p>
        )}
        <Link className="btn inline-block" href="/facturacion">✎ Cargar / editar OC y FC en Facturación</Link>
        {!!facturas?.length && (
          <div className="space-y-2 rounded-md border border-zinc-200 bg-zinc-50 p-3">
            <p className="text-sm text-zinc-600">
              <b>Cargadas a mano antes (no cuentan):</b> esta lista vieja ya no se usa. Si la FC ya está en Facturación, eliminala de acá.
            </p>
            <table className="w-full text-sm">
              <tbody>
                {facturas.map((f) => (
                  <tr key={f.id}>
                    <td className="td">{fecha(f.fecha)}</td>
                    <td className="td">{f.numero}</td>
                    <td className="td text-right tabular-nums">{pesos(Number(f.monto_neto))}</td>
                    <td className="td">{f.observaciones}</td>
                    <td className="td text-right">
                      <FormAccion action={eliminarFactura} boton="Eliminar" variante="sec">
                        <input type="hidden" name="id" value={f.id} />
                        <input type="hidden" name="presupuesto_id" value={id} />
                      </FormAccion>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </section>
    </div>
  );
}
