import Link from "next/link";
import { SelectorBuscable } from "@/components/selector-buscable";
import { guardarConcepto } from "@/app/actions";
import { BotonEliminarConcepto } from "@/components/boton-eliminar-concepto";
import { CampoPesosForm } from "@/components/campo-pesos-form";
import { EtiquetaArea } from "@/components/etiqueta-area";
import { FormAccion } from "@/components/form-accion";
import { coincide, textoMarkup, urlCatalogo, type Estado } from "@/lib/catalogo";
import { colorDeArea } from "@/lib/colores-area";
import { pesos } from "@/lib/formato";
import { ordenarPorNombre } from "@/lib/opciones";
import { numONull } from "@/lib/presupuesto-calc";
import { UNIDADES } from "@/lib/servicios/datos";
import { createClient } from "@/lib/supabase/server";
import { Buscador } from "./buscador";
import { Campo, ChipCheck, Lapiz, ListaYPanel, Panel, tdClase, thClase } from "./comun";

type Opc = { id: string; nombre: string };
type Rubro = Opc & { area_id: string | null };
type Area = Opc & { color: string | null };
type Concepto = Record<string, unknown> & { id: string; nombre: string; rubro_id: string; activo: boolean };

export async function TabConceptos({ estado }: { estado: Estado }) {
  const supabase = await createClient();
  const [{ data: conceptos }, { data: rubros }, { data: proveedores }, { data: areas }, { data: tramos }] = await Promise.all([
    supabase.from("conceptos").select("*").order("nombre"),
    supabase.from("rubros").select("id, nombre, area_id").order("orden"),
    supabase.from("proveedores").select("id, nombre").order("nombre"),
    supabase.from("areas").select("id, nombre, color").order("orden"),
    supabase.from("markup_tramos").select("area_id"),
  ]);
  ordenarPorNombre<{ nombre?: string | null; email?: string | null }>(conceptos, proveedores, areas);
  const lista = (conceptos ?? []) as Concepto[];
  const r = (rubros ?? []) as Rubro[];
  const a = (areas ?? []) as Area[];
  const p = (proveedores ?? []) as Opc[];
  const nombreProv = new Map(p.map((x) => [x.id, x.nombre]));
  const areasConTramos = new Set((tramos ?? []).map((t) => t.area_id as string));
  const areasConRubros = a.filter((x) => r.some((y) => y.area_id === x.id));
  const filtro = estado.area;

  const rubroVisible = (rubro: Rubro) => !filtro || (filtro === "comunes" ? !rubro.area_id : !rubro.area_id || rubro.area_id === filtro);
  const conceptoVisible = (c: Concepto) =>
    !(filtro && filtro !== "comunes" && ((c.areas_ocultas as string[] | null) ?? []).includes(filtro)) &&
    coincide(estado.q, c.nombre, c.texto_cliente as string | null, nombreProv.get(c.proveedor_id as string));
  const grupos = r
    .filter(rubroVisible)
    .map((rubro) => ({ rubro, conceptos: lista.filter((c) => c.rubro_id === rubro.id && conceptoVisible(c)) }))
    .filter((g) => g.conceptos.length);

  const filtros = [{ id: "", nombre: "Todas las áreas" }, ...areasConRubros, { id: "comunes", nombre: "Solo comunes" }];
  const editando = estado.editar === "nuevo" ? null : lista.find((c) => c.id === estado.editar);
  const abierto = estado.editar === "nuevo" || !!editando;
  const cerrar = urlCatalogo(estado, { editar: "" });

  const panel = abierto && (
    <Panel titulo={editando ? `Editar: ${editando.nombre}` : "Nuevo concepto"} cerrar={cerrar}>
      <FormularioConcepto
        key={editando?.id ?? "nuevo"}
        c={editando ?? undefined}
        rubros={r}
        proveedores={p}
        areas={a}
        areasConRubros={areasConRubros}
        areasConTramos={areasConTramos}
      />
      {editando && (
        <div className="border-t border-zinc-100 pt-3">
          <BotonEliminarConcepto id={editando.id} nombre={editando.nombre} />
        </div>
      )}
    </Panel>
  );

  return (
    <ListaYPanel panel={panel}>
      <datalist id="unidades">{UNIDADES.map((u) => <option key={u} value={u} />)}</datalist>
      <div className="mb-3 flex flex-wrap items-center gap-2">
        <Buscador placeholder="Buscar concepto…" />
        <nav className="flex flex-wrap gap-1.5" aria-label="Filtrar por área">
          {filtros.map((o) => (
            <Link
              key={o.id || "todas"}
              href={urlCatalogo(estado, { area: o.id, editar: "" })}
              scroll={false}
              aria-current={filtro === o.id ? "page" : undefined}
              className={`rounded-full border px-2.5 py-1 text-xs ${filtro === o.id ? "border-zinc-900 bg-zinc-900 text-white" : "border-zinc-300 bg-white hover:bg-zinc-50"}`}
            >
              {o.nombre}
            </Link>
          ))}
        </nav>
        <Link href={urlCatalogo(estado, { editar: "nuevo" })} scroll={false} className="btn ml-auto">
          + Nuevo concepto
        </Link>
      </div>
      <div className="overflow-x-auto rounded-lg border border-zinc-200 bg-white">
        <table className="w-full text-sm">
          <thead>
            <tr>
              <th className={thClase}>Concepto</th>
              <th className={`${thClase} hidden sm:table-cell`}>Proveedor habitual</th>
              <th className={`${thClase} text-right`}>Tarifa</th>
              <th className={`${thClase} text-right`}>Markup</th>
              <th className={`${thClase} w-10`} />
            </tr>
          </thead>
          <tbody>
            {grupos.map(({ rubro, conceptos: cs }) => {
              const porTramo = !!rubro.area_id && areasConTramos.has(rubro.area_id);
              return [
                <tr key={rubro.id}>
                  <td colSpan={5} className="border-b border-zinc-200 bg-zinc-50 px-3 py-1.5">
                    <span className="mr-2 text-xs font-semibold uppercase tracking-wide text-zinc-600">{rubro.nombre}</span>
                    {rubro.area_id ? (
                      <EtiquetaArea nombre={a.find((x) => x.id === rubro.area_id)?.nombre} color={colorDeArea(a, rubro.area_id)} />
                    ) : (
                      <span className="rounded-full bg-zinc-200 px-2 py-0.5 text-xs text-zinc-600">Común</span>
                    )}
                  </td>
                </tr>,
                ...cs.map((c) => {
                  const href = urlCatalogo(estado, { editar: c.id });
                  const sel = c.id === estado.editar;
                  const tarifa = numONull(c.tarifa as string | null);
                  const markup = textoMarkup(numONull(c.markup as string | null));
                  return (
                    <tr key={c.id} className={`${sel ? "bg-blue-50" : "hover:bg-zinc-50"} ${c.activo ? "" : "text-zinc-400"}`}>
                      <td className={tdClase}>
                        <Link href={href} scroll={false} className="hover:underline">{c.nombre}</Link>
                        {!c.activo && <span className="ml-2 text-xs">(inactivo)</span>}
                      </td>
                      <td className={`${tdClase} hidden sm:table-cell`}>{nombreProv.get(c.proveedor_id as string) ?? <span className="text-zinc-400">—</span>}</td>
                      <td className={`${tdClase} whitespace-nowrap text-right tabular-nums`}>
                        {tarifa == null ? <span className="text-zinc-400">A cotizar</span> : `${pesos(tarifa)}${c.unidad ? ` / ${c.unidad}` : ""}`}
                      </td>
                      <td className={`${tdClase} whitespace-nowrap text-right tabular-nums`}>
                        {markup ?? <span className="text-zinc-400">{porTramo ? "Por tramo" : "General"}</span>}
                      </td>
                      <td className={`${tdClase} text-right`}><Lapiz href={href} activo={sel} /></td>
                    </tr>
                  );
                }),
              ];
            })}
            {!grupos.length && (
              <tr>
                <td colSpan={5} className="px-3 py-6 text-center text-zinc-500">No hay conceptos{estado.q ? ` con “${estado.q}”` : ""}.</td>
              </tr>
            )}
          </tbody>
        </table>
      </div>
    </ListaYPanel>
  );
}

function FormularioConcepto({
  c,
  rubros,
  proveedores,
  areas,
  areasConRubros,
  areasConTramos,
}: {
  c?: Concepto;
  rubros: Rubro[];
  proveedores: Opc[];
  areas: Area[];
  areasConRubros: Area[];
  areasConTramos: Set<string>;
}) {
  const v = (k: string) => (c?.[k] == null ? "" : String(c[k]));
  const ocultas = (c?.areas_ocultas as string[] | null) ?? [];
  const porDefecto = (c?.por_defecto_areas as string[] | null) ?? [];
  const rubro = rubros.find((x) => x.id === c?.rubro_id);
  const porTramo = !!rubro?.area_id && areasConTramos.has(rubro.area_id);
  return (
    <FormAccion action={guardarConcepto} boton={c ? "Guardar" : "Agregar"} className="space-y-3">
      {c && <input type="hidden" name="id" value={c.id} />}
      <Campo etiqueta="Nombre">
        <input name="nombre" defaultValue={v("nombre")} required className="input" />
      </Campo>
      <Campo etiqueta={<>Cómo lo ve el cliente <span className="text-zinc-400">(opcional)</span></>} ayuda="Es el texto del documento para el cliente. Vacío = va el nombre.">
        <input name="texto_cliente" defaultValue={v("texto_cliente")} placeholder="Ej. Promotoras con uniforme de la marca" className="input" />
      </Campo>
      <div className="grid grid-cols-2 gap-3">
        <Campo etiqueta="Rubro">
          <SelectorBuscable name="rubro_id" etiqueta="Rubro" required placeholder="Elegí…" defaultValor={v("rubro_id") || null} opciones={rubros.map((x) => ({ valor: x.id, texto: x.nombre }))} />
        </Campo>
        <Campo etiqueta="Unidad">
          <input name="unidad" defaultValue={v("unidad")} list="unidades" className="input" />
        </Campo>
        <Campo etiqueta="Tarifa (costo neto)" ayuda="Vacía = se cotiza cada vez.">
          <CampoPesosForm name="tarifa" defaultValue={numONull(c?.tarifa as string | null)} placeholder="A cotizar" etiqueta="Tarifa (costo neto)" className="input" />
        </Campo>
        <Campo etiqueta="Markup" ayuda={porTramo ? "1,4 = +40 %. Vacío = por tramo." : "1,4 = +40 %. Vacío = el general."}>
          <input name="markup" type="number" step="any" min="0" defaultValue={v("markup")} placeholder={porTramo ? "Por tramo" : "General"} className="input" />
        </Campo>
        <Campo etiqueta="Proveedor habitual">
          <SelectorBuscable name="proveedor_id" etiqueta="Proveedor" placeholder="—" defaultValor={v("proveedor_id") || null} opciones={[{ valor: "", texto: "—" }, ...proveedores.map((x) => ({ valor: x.id, texto: x.nombre }))]} />
        </Campo>
        <Campo etiqueta="Origen">
          <select name="origen" defaultValue={v("origen") || "proveedor"} className="input">
            <option value="proveedor">Proveedor</option>
            <option value="propio">Propio</option>
            <option value="personal">Personal</option>
          </select>
        </Campo>
      </div>
      <Campo etiqueta="Se carga solo al crear un presupuesto de">
        <div className="flex flex-wrap gap-1.5">
          {areas.map((x) => <ChipCheck key={x.id} name="por_defecto_areas" value={x.id} checked={porDefecto.includes(x.id)}>{x.nombre}</ChipCheck>)}
        </div>
      </Campo>
      {areasConRubros.length > 0 && (
        <Campo etiqueta="No se ofrece en" ayuda="Tocá para prender o apagar.">
          <div className="flex flex-wrap gap-1.5">
            {areasConRubros.map((x) => <ChipCheck key={x.id} name="areas_ocultas" value={x.id} checked={ocultas.includes(x.id)}>{x.nombre}</ChipCheck>)}
          </div>
        </Campo>
      )}
      {c && <label className="flex items-center gap-2 text-sm"><input type="checkbox" name="activo" defaultChecked={c.activo} /> Activo</label>}
    </FormAccion>
  );
}
