import Link from "next/link";
import { notFound } from "next/navigation";
import { Suspense } from "react";
import { DocumentoCliente } from "@/components/documento-cliente";
import { firmaDocumento, htmlDocumento, type DatosDoc } from "@/lib/documento-cliente";
import { createClient } from "@/lib/supabase/server";
import { calcularLinea, conTramo, lineaDesdeFila, numONull, paramsDeArea, type Parametros } from "@/lib/presupuesto-calc";
import { parametros, tramos } from "@/lib/servicios/datos";

export default function Page({ params, searchParams }: PageProps<"/presupuestos/[id]/cliente">) {
  return (
    <Suspense fallback={<p className="text-sm text-zinc-500">Cargando…</p>}>
      <Vista params={params} searchParams={searchParams} />
    </Suspense>
  );
}

type Fila = Parameters<typeof lineaDesdeFila>[0] & {
  concepto: string;
  concepto_id?: string | null;
  orden: number;
  unidad: string | null;
  base?: string | null;
  altura?: string | null;
};

/**
 * Lo que ve el cliente: la carta con los rubros, sus ítems y la cotización (sin costos, markup ni observaciones).
 * Se puede editar como un Word; lo editado se guarda solo y queda en Pendientes hasta que se descarga.
 */
async function Vista({ params, searchParams }: { params: Promise<{ id: string }>; searchParams: Promise<Record<string, string | string[] | undefined>> }) {
  const { id } = await params;
  const version = Number((await searchParams).version) || null;
  const supabase = await createClient();
  const [{ data: p }, paramsBase, { data: rubros }, listaTramos, guardado] = await Promise.all([
    supabase.from("presupuestos").select("*, clientes(nombre, email), presupuesto_lineas(*)").eq("id", id).maybeSingle(),
    parametros(),
    supabase.from("rubros").select("id, nombre, orden").order("orden"),
    tramos(),
    // Si todavía no se corrió el SQL, no hay documentos guardados (se arma siempre de cero).
    supabase.from("documentos_cliente").select("html, firma").eq("presupuesto_id", id).maybeSingle(),
  ]);
  if (!p) notFound();
  const paramsActuales = paramsDeArea(paramsBase, listaTramos, p.area_id, p.markup_tramo_fijo);

  let filas = (p.presupuesto_lineas as Fila[]).filter((l) => l.presupuestada);
  let cab = p;
  let params_: Parametros & { ivaPct: number } = paramsActuales;
  if (version) {
    const { data: v } = await supabase.from("presupuesto_versiones").select("datos").eq("presupuesto_id", id).eq("version", version).maybeSingle();
    if (!v) notFound();
    const datos = v.datos as { cabecera: typeof p; lineas: Fila[]; parametros: Parametros & { ivaPct: number } };
    filas = datos.lineas;
    cab = { ...p, ...datos.cabecera };
    params_ = datos.parametros;
  }

  // "Cómo lo ve el cliente" de cada concepto del catálogo (si la columna todavía no existe, va el nombre).
  const idsConcepto = [...new Set(filas.map((f) => f.concepto_id).filter((x): x is string => !!x))];
  const textos = idsConcepto.length ? await supabase.from("conceptos").select("id, texto_cliente").in("id", idsConcepto) : null;
  const textoDe = new Map(((textos && !textos.error ? textos.data : []) ?? []).map((c) => [c.id as string, c.texto_cliente as string | null]));

  // Markup por tramo (Trade): sale del costo total de estas mismas líneas.
  const pCalc = conTramo(filas.map(lineaDesdeFila), params_);
  const lineas = [...filas].sort((a, b) => a.orden - b.orden).map((f) => ({ f, venta: calcularLinea(lineaDesdeFila(f), pCalc).venta }));
  // Rubros en el orden en que se acomodaron en el presupuesto (el de su primera línea).
  const primera = (rubroId: string) => lineas.findIndex((x) => x.f.rubro_id === rubroId);
  const grupos = (rubros ?? [])
    .map((rubro) => ({ nombre: rubro.nombre as string, id: rubro.id as string, items: lineas.filter((x) => x.f.rubro_id === rubro.id) }))
    .filter((g) => g.items.length)
    .sort((a, b) => primera(a.id) - primera(b.id));
  const sinRubro = lineas.filter((x) => !(rubros ?? []).some((r) => r.id === x.f.rubro_id));
  if (sinRubro.length) grupos.push({ nombre: "Otros", id: "otros", items: sinRubro });

  const redondo = (n: number) => Math.round(n * 100) / 100;
  const datos: DatosDoc = {
    fechaElaboracion: cab.fecha_elaboracion,
    // Solo la marca: si el presupuesto no tiene, el documento no nombra a nadie.
    cliente: cab.marca?.trim() || null,
    titulo: cab.titulo,
    fechaEvento: cab.fecha_evento ?? null,
    fechaEventoHasta: cab.fecha_evento_hasta ?? null,
    lugar: cab.lugar ?? null,
    rubros: grupos.map((g) => ({
      nombre: g.nombre,
      total: redondo(g.items.reduce((s, x) => s + x.venta, 0)),
      lineas: g.items.map(({ f }) => ({
        concepto: f.concepto,
        textoCliente: f.concepto_id ? textoDe.get(f.concepto_id) : null,
        cantidad: numONull(f.cantidad),
        dias: numONull(f.dias),
        horas: numONull(f.horas),
        unidad: f.unidad,
        base: numONull(f.base ?? null),
        altura: numONull(f.altura ?? null),
      })),
    })),
    total: redondo(lineas.reduce((s, x) => s + x.venta, 0)),
  };
  const original = htmlDocumento(datos);
  const firma = firmaDocumento(datos);
  const doc = !version && !guardado.error ? guardado.data : null;

  return (
    <div className="mx-auto max-w-[900px] space-y-3">
      <Link className="text-sm underline print:hidden" href={`/presupuestos/${id}`}>← Volver al presupuesto</Link>
      <DocumentoCliente
        presupuestoId={id}
        original={original}
        guardado={doc?.html ?? null}
        firma={firma}
        firmaGuardada={doc?.firma ?? null}
        editable={!version}
        nombreArchivo={`Presupuesto ${cab.codigo ?? ""} - ${cab.titulo}${version ? ` v${version}` : ""}`.trim()}
        mail={
          version
            ? undefined
            : {
                emailCliente: (p.clientes as { email: string | null } | null)?.email ?? "",
                asunto: `Presupuesto ${cab.codigo ?? ""} - ${cab.titulo}`.trim(),
                quien: cab.marca?.trim() || (p.clientes as { nombre: string } | null)?.nombre || "",
                total: datos.total,
                borrador: p.estado === "borrador",
              }
        }
      />
    </div>
  );
}
