import Link from "next/link";
import { notFound } from "next/navigation";
import { Suspense } from "react";
import { EditorPresupuesto } from "@/components/editor-presupuesto";
import { eerrPorRubro, signo } from "@/lib/compras";
import { costoPersonal } from "@/lib/servicios/costo-personal";
import { ReiniciarAlEntrar } from "@/components/reiniciar-al-entrar";
import { createClient } from "@/lib/supabase/server";
import { costoLinea, costoReal, estaCongelado, lineaDesdeFila, numONull, paramsDeArea, resumenPresupuesto, type Estado } from "@/lib/presupuesto-calc";
import { AgregadosPresupuesto, AvisoAgregado } from "@/components/agregados-presupuesto";
import type { Orden } from "@/lib/orden-publicidad";
import { CambiarNombre } from "@/components/cambiar-nombre";
import { catalogo, referenciasMedidas, historialLineas } from "@/lib/servicios/datos";
import { fecha, hoy } from "@/lib/formato";
import { AccionesPapelera } from "@/components/acciones-papelera";

export default function Page({ params }: PageProps<"/presupuestos/[id]">) {
  return (
    <Suspense fallback={<p className="text-sm text-zinc-500">Cargando…</p>}>
      <Detalle params={params} />
    </Suspense>
  );
}

async function Detalle({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const supabase = await createClient();
  const [{ data: p }, cat, { data: versiones }, referencias, historial] = await Promise.all([
    supabase.from("presupuestos").select("*, presupuesto_lineas(*)").eq("id", id).maybeSingle(),
    catalogo(),
    supabase.from("presupuesto_versiones").select("id, version, aprobado_at, datos->totales, datos->estado").eq("presupuesto_id", id).order("version", { ascending: false }),
    referenciasMedidas(),
    historialLineas(),
  ]);
  if (!p) notFound();
  const { data: autor } = p.created_by
    ? await supabase.from("usuarios").select("nombre, email").eq("id", p.created_by).maybeSingle()
    : { data: null };

  // En la Papelera: no se edita; se puede restaurar o borrar definitivamente.
  if (p.eliminado_at) {
    return (
      <div className="space-y-4">
        <h1 className="text-xl font-semibold">{p.codigo} · {p.titulo}</h1>
        <div className="card space-y-3 border-red-200 bg-red-50">
          <p className="text-sm text-red-900">
            Este presupuesto está en la <b>Papelera</b> desde el {fecha(p.eliminado_at)}. No aparece en Presupuestos, Facturación ni Panel.
          </p>
          <AccionesPapelera id={p.id} nombre={`${p.codigo ?? ""} · ${p.titulo}`} alBorrar="/papelera" />
        </div>
        <Link className="text-sm underline" href="/papelera">Ir a la Papelera</Link>
      </div>
    );
  }

  // Agregados (pedidos extra del cliente sobre este presupuesto) y, si este es un agregado, su original.
  // Antes de correr el SQL de agregados no hay columna agregado_de: no se muestra nada.
  const agregadoDe = (p as { agregado_de?: string | null }).agregado_de ?? null;
  const SEL = "id, codigo, titulo, estado, area_id, markup_tramo_fijo, presupuesto_lineas(*)";
  const [{ data: deEste }, { data: original }, { data: hermanos }] = await Promise.all([
    supabase.from("presupuestos").select(SEL).eq("agregado_de", id).is("eliminado_at", null).order("codigo"),
    agregadoDe ? supabase.from("presupuestos").select(SEL).eq("id", agregadoDe).maybeSingle() : Promise.resolve({ data: null }),
    agregadoDe
      ? supabase.from("presupuestos").select(SEL).eq("agregado_de", agregadoDe).neq("id", id).is("eliminado_at", null)
      : Promise.resolve({ data: [] }),
  ]);
  type Otro = { id: string; codigo: string | null; titulo: string; estado: string; area_id: string | null; markup_tramo_fijo: unknown; presupuesto_lineas: unknown[] | null };
  const totales = (a: Otro) =>
    resumenPresupuesto(
      ((a.presupuesto_lineas ?? []) as Parameters<typeof lineaDesdeFila>[0][]).map(lineaDesdeFila),
      [],
      paramsDeArea(cat.parametros, cat.tramos, a.area_id, a.markup_tramo_fijo == null ? null : Number(a.markup_tramo_fijo)),
    );
  const agregados = ((deEste ?? []) as Otro[]).map((a) => ({
    id: a.id,
    codigo: a.codigo,
    titulo: a.titulo,
    estado: a.estado,
    venta: totales(a).venta,
  }));
  // "Todo el proyecto": el original y sus agregados (menos rechazados y cancelados), sin contar este presupuesto,
  // que se suma en vivo en el editor.
  const otros = ((agregadoDe ? [original, ...(hermanos ?? [])] : (deEste ?? [])) as (Otro | null)[]).filter(
    (a): a is Otro => !!a && a.estado !== "rechazado" && a.estado !== "cancelado",
  );
  const proyecto =
    otros.length
      ? otros.reduce(
          (t, a) => {
            const r = totales(a);
            return { costo: t.costo + r.costo, venta: t.venta + r.venta, contribucion: t.contribucion + r.contribucion, agregados: t.agregados };
          },
          // Cantidad de agregados: si este es un agregado, el original está en otros y este no (se compensan).
          { costo: 0, venta: 0, contribucion: 0, agregados: otros.length },
        )
      : null;
  const conColumna = "agregado_de" in p;
  const puedeAgregar = conColumna && !agregadoDe && (p.estado === "enviado" || estaCongelado(p.estado as Estado));

  const sigmaConfigurado = !!process.env.SIGMA_TOKEN;
  // Aprobado: costo real cargado hasta hoy (facturas de compra + lo cargado a mano), igual que en Costos reales.
  let costoRealCargado: number | null = null;
  if (estaCongelado(p.estado as Estado)) {
    const [{ data: compras, error: eCompras }, cp] = await Promise.all([
      supabase.from("facturas_compra_items").select("neto, linea_id, cuenta_id, todo_presupuesto, facturas_compra(tipo)").eq("presupuesto_id", id),
      costoPersonal(supabase, [id]),
    ]);
    const estimado = cp.estimado.get(id) ?? 0;
    const filasL = p.presupuesto_lineas as (Parameters<typeof lineaDesdeFila>[0] & { id: string; rubro_id: string | null })[];
    const e = eerrPorRubro(
      filasL.map((f) => {
        const l = lineaDesdeFila(f);
        return { id: f.id, rubroId: f.rubro_id, concepto: "", costo: f.presupuestada === false ? 0 : costoLinea(l), manual: costoReal(l) };
      }),
      [
        ...(eCompras ? [] : (compras ?? [])).map((c) => ({
          neto: signo((c.facturas_compra as unknown as { tipo: string } | null)?.tipo ?? "FA") * Number(c.neto),
          linea_id: c.linea_id as string | null,
          todo: !!c.todo_presupuesto,
          rubro: !c.linea_id && c.cuenta_id && cp.cuentasPersonal.has(c.cuenta_id as string) ? cp.rubroPersonal : null,
        })),
        // Horas de personal imputadas sin factura todavía: cuentan desde ya.
        ...(estimado > 0 ? [{ neto: estimado, linea_id: null, rubro: cp.rubroPersonal }] : []),
      ],
    );
    costoRealCargado = e.cargado;
  }
  type Fila = Record<string, unknown> & { id: string; orden: number; presupuestada: boolean };
  const lineas = (p.presupuesto_lineas as Fila[]).filter((l) => l.presupuestada).sort((a, b) => a.orden - b.orden);

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-2">
        {/* Aprobado: el editor está congelado, el nombre se cambia desde acá. Si no, desde "Proyecto / evento". */}
        {estaCongelado(p.estado as Estado) ? (
          <CambiarNombre id={p.id} codigo={p.codigo} titulo={p.titulo} />
        ) : (
          <h1 className="text-xl font-semibold">{p.codigo} · {p.titulo}</h1>
        )}
        {sigmaConfigurado && p.estado !== "facturado" && (
          <Link className="btn-sec" href={`/presupuestos/${id}/facturar`}>Facturar en Sigma</Link>
        )}
      </div>

      {original && <AvisoAgregado original={{ id: original.id as string, codigo: original.codigo as string | null, titulo: original.titulo as string }} />}

      {/* Cada vez que se abre, muestra lo guardado (no cambios sin guardar de una visita anterior). */}
      <ReiniciarAlEntrar>
      <EditorPresupuesto
        key={`${p.updated_at}-${p.estado}-${p.version}`}
        cat={cat}
        estado={p.estado}
        version={p.version}
        codigo={p.codigo}
        versiones={(versiones ?? []).map((v) => ({
          version: v.version as number,
          aprobadoAt: v.aprobado_at as string,
          venta: (v.totales as { venta: number } | null)?.venta ?? null,
          estado: (v.estado as string | null) ?? "aprobado",
        }))}
        referencias={referencias}
        historial={historial}
        hoy={hoy()}
        fechaCertificacion={p.fecha_certificacion}
        actualizado={p.updated_at}
        markupTramoFijo={p.markup_tramo_fijo == null ? null : Number(p.markup_tramo_fijo)}
        elaboradoPor={autor ? autor.nombre || autor.email : null}
        proyecto={proyecto}
        costoRealCargado={costoRealCargado}
        agregados={<AgregadosPresupuesto presupuestoId={p.id} puedeAgregar={puedeAgregar} agregados={agregados} />}
        inicial={{
          id: p.id,
          cliente_id: p.cliente_id,
          marca: p.marca,
          titulo: p.titulo,
          area_id: p.area_id,
          responsable: p.responsable,
          fecha_elaboracion: p.fecha_elaboracion,
          fecha_evento: p.fecha_evento,
          fecha_evento_hasta: (p.fecha_evento_hasta as string | null | undefined) ?? null,
          lugar: (p.lugar as string | null | undefined) ?? null,
          fecha_envio: p.fecha_envio,
          notas: p.notas,
          lineas: lineas.map((l) => ({
            id: l.id,
            rubro_id: l.rubro_id as string | null,
            concepto_id: l.concepto_id as string | null,
            concepto: l.concepto as string,
            observaciones: l.observaciones as string | null,
            origen: l.origen as "propio" | "proveedor" | "personal",
            proveedor: l.proveedor as string | null,
            unidad: l.unidad as string | null,
            precio_unitario: numONull(l.precio_unitario as string),
            cantidad: numONull(l.cantidad as string),
            horas: numONull(l.horas as string),
            dias: numONull(l.dias as string),
            markup: numONull(l.markup as string),
            markup_concepto: numONull(l.markup_concepto as string),
            base: numONull(l.base as string),
            altura: numONull(l.altura as string),
            cotizacion_total: numONull(l.cotizacion_total as string),
            markup_ref_presupuesto_id: (l.markup_ref_presupuesto_id as string | null) ?? null,
            orden_publicidad: (l.orden_publicidad as Orden | null) ?? null,
          })),
        }}
      />
      </ReiniciarAlEntrar>

    </div>
  );
}
