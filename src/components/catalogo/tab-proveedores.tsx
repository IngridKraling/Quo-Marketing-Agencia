import Link from "next/link";
import { guardarMedioProveedor, guardarProveedor, quitarMedioProveedor, sincronizarProveedores, unirProveedor } from "@/app/actions";
import { FormAccion } from "@/components/form-accion";
import { coincide, urlCatalogo, type Estado } from "@/lib/catalogo";
import { TIPOS_SOPORTE, type ClaseMedio } from "@/lib/medios-proveedor";
import { alfabetico, ordenarPorNombre } from "@/lib/opciones";
import { createClient } from "@/lib/supabase/server";
import { Buscador } from "./buscador";
import { Campo, ChipCheck, Lapiz, ListaYPanel, Panel, tdClase, thClase } from "./comun";

export type Medio = { id: string; proveedor_id: string; clase: ClaseMedio; nombre: string; tipo: string | null; provincia: string | null; medida: string | null };
type Proveedor = { id: string; nombre: string; activo: boolean; sigma_id?: string | null; cuit?: string | null; proveedor_rubros: { rubro_id: string }[] | null };
type Rubro = { id: string; nombre: string; area_id: string | null; modo: string | null };
type Area = { id: string; nombre: string };

export async function TabProveedores({ estado }: { estado: Estado }) {
  const supabase = await createClient();
  const [{ data: proveedores }, { data: rubros }, { data: areas }, medios] = await Promise.all([
    supabase.from("proveedores").select("*, proveedor_rubros(rubro_id)").order("nombre"),
    supabase.from("rubros").select("id, nombre, area_id, modo").eq("activo", true).order("orden"),
    supabase.from("areas").select("id, nombre").order("orden"),
    supabase.from("proveedor_medios").select("*"),
  ]);
  return (
    <VistaProveedores
      estado={estado}
      proveedores={(proveedores ?? []) as Proveedor[]}
      rubros={(rubros ?? []) as Rubro[]}
      areas={(areas ?? []) as Area[]}
      // Si la tabla todavía no existe (falta correr el SQL), la pantalla sigue andando sin las listas.
      medios={((medios.error ? [] : medios.data) ?? []) as Medio[]}
      sigma={!!process.env.SIGMA_TOKEN}
    />
  );
}

/** La pantalla (sin la carga de datos). */
export function VistaProveedores({
  estado,
  proveedores,
  rubros,
  areas,
  medios,
  sigma = false,
}: {
  estado: Estado;
  proveedores: Proveedor[];
  rubros: Rubro[];
  areas: Area[];
  medios: Medio[];
  sigma?: boolean;
}) {
  ordenarPorNombre<{ nombre?: string | null; email?: string | null }>(proveedores, areas);
  const rubrosEmisoras = new Set(rubros.filter((r) => r.modo === "salidas").map((r) => r.id));
  const rubrosSoportes = new Set(rubros.filter((r) => r.modo === "periodo").map((r) => r.id));
  const nombreRubro = new Map(rubros.map((r) => [r.id, r.nombre]));
  const marcadosDe = (p: Proveedor) => (p.proveedor_rubros ?? []).map((r) => r.rubro_id).filter((id) => nombreRubro.has(id));
  const mediosDe = (id: string, clase: ClaseMedio) =>
    medios
      .filter((m) => m.proveedor_id === id && m.clase === clase)
      .sort((a, b) => alfabetico(a.provincia ?? "", b.provincia ?? "") || alfabetico(a.nombre, b.nombre));

  // Activos primero, después los inactivos (en gris).
  const visibles = proveedores
    .filter((p) => coincide(estado.q, p.nombre, p.sigma_id, p.cuit, ...marcadosDe(p).map((id) => nombreRubro.get(id))))
    .sort((a, b) => Number(b.activo) - Number(a.activo));
  const deSigma = proveedores.filter((p) => p.sigma_id);
  const hayDeSigma = deSigma.length > 0;
  const editando = estado.editar === "nuevo" ? null : proveedores.find((p) => p.id === estado.editar);
  const abierto = estado.editar === "nuevo" || !!editando;

  const gruposRubros = [
    { titulo: "Comunes", rubros: rubros.filter((r) => !r.area_id) },
    ...areas.map((a) => ({ titulo: a.nombre, rubros: rubros.filter((r) => r.area_id === a.id) })),
  ].filter((g) => g.rubros.length);

  const panel = abierto && (
    <Panel titulo={editando ? `Editar: ${editando.nombre}` : "Nuevo proveedor"} cerrar={urlCatalogo(estado, { editar: "" })}>
      <FormAccion key={editando?.id ?? "nuevo"} action={guardarProveedor} boton={editando ? "Guardar" : "Agregar"} className="space-y-3">
        {editando && <input type="hidden" name="id" value={editando.id} />}
        <Campo etiqueta="Nombre">
          <input name="nombre" defaultValue={editando?.nombre} required className="input" />
        </Campo>
        <Campo etiqueta="En qué rubros trabaja" ayuda="En cada presupuesto se ofrece solo en esos rubros.">
          <div className="space-y-2">
            {gruposRubros.map((g) => (
              <div key={g.titulo}>
                <p className="mb-1 text-xs font-medium text-zinc-600">{g.titulo}</p>
                <div className="flex flex-wrap gap-1.5">
                  {g.rubros.map((r) => (
                    <ChipCheck key={r.id} name="rubros" value={r.id} checked={!!editando && marcadosDe(editando).includes(r.id)}>{r.nombre}</ChipCheck>
                  ))}
                </div>
              </div>
            ))}
          </div>
        </Campo>
        {editando && <label className="flex items-center gap-2 text-sm"><input type="checkbox" name="activo" defaultChecked={editando.activo} /> Activo</label>}
      </FormAccion>
      {editando?.sigma_id && (
        <p className="mt-3 text-xs text-zinc-500">
          Viene de Sigma: código {editando.sigma_id}
          {editando.cuit ? ` · CUIT ${editando.cuit}` : ""}
        </p>
      )}
      {editando && !editando.sigma_id && hayDeSigma && (
        <div className="mt-4 space-y-2 rounded-lg border border-amber-200 bg-amber-50 p-3">
          <p className="text-sm font-medium">Este proveedor no está en Sigma</p>
          <p className="text-xs text-zinc-600">
            Si es el mismo que uno de Sigma con otro nombre, unilos: se le pasan los rubros, emisoras, carteles y compras, y este se borra.
          </p>
          <FormAccion key={`unir-${editando.id}`} action={unirProveedor} boton="Unir" variante="sec" className="space-y-2">
            <input type="hidden" name="id" value={editando.id} />
            <input name="sigma" list="proveedores-sigma" required placeholder="Buscar el proveedor de Sigma…" className="input" aria-label="Proveedor de Sigma" />
            <datalist id="proveedores-sigma">
              {deSigma.map((p) => <option key={p.id} value={p.nombre} />)}
            </datalist>
          </FormAccion>
        </div>
      )}
      {editando && marcadosDe(editando).some((r) => rubrosEmisoras.has(r)) && <Medios p={editando} clase="emisora" lista={mediosDe(editando.id, "emisora")} />}
      {editando && marcadosDe(editando).some((r) => rubrosSoportes.has(r)) && <Medios p={editando} clase="soporte" lista={mediosDe(editando.id, "soporte")} />}
    </Panel>
  );

  return (
    <ListaYPanel panel={panel}>
      <div className="mb-3 flex flex-wrap items-center gap-2">
        <Buscador placeholder="Buscar proveedor o rubro…" />
        <div className="ml-auto flex flex-wrap items-center gap-2">
          {sigma && <FormAccion action={sincronizarProveedores} boton="Sincronizar desde Sigma" variante="sec" />}
          <Link href={urlCatalogo(estado, { editar: "nuevo" })} scroll={false} className="btn">
            + Nuevo proveedor
          </Link>
        </div>
      </div>
      <div className="overflow-x-auto rounded-lg border border-zinc-200 bg-white">
        <table className="w-full text-sm">
          <thead>
            <tr>
              <th className={thClase}>Proveedor</th>
              <th className={thClase}>Rubros</th>
              <th className={`${thClase} w-10`} />
            </tr>
          </thead>
          <tbody>
            {visibles.map((p) => {
              const href = urlCatalogo(estado, { editar: p.id });
              const sel = p.id === estado.editar;
              const emisoras = mediosDe(p.id, "emisora").length;
              const soportes = mediosDe(p.id, "soporte").length;
              const marcados = marcadosDe(p);
              return (
                <tr key={p.id} className={`${sel ? "bg-blue-50" : "hover:bg-zinc-50"} ${p.activo ? "" : "text-zinc-400"}`}>
                  <td className={tdClase}>
                    <Link href={href} scroll={false} className="hover:underline">{p.nombre}</Link>
                    {!p.activo && <span className="ml-2 text-xs">(inactivo)</span>}
                    {p.sigma_id ? (
                      <span className="ml-2 text-xs text-zinc-400">{p.sigma_id}</span>
                    ) : (
                      hayDeSigma && <span className="ml-2 inline-block whitespace-nowrap rounded-full bg-amber-100 px-2 py-0.5 text-xs text-amber-800">No está en Sigma</span>
                    )}
                  </td>
                  <td className={tdClase}>
                    <div className="flex flex-wrap items-center gap-1">
                      {marcados.length ? (
                        marcados.map((id) => <span key={id} className="rounded-full bg-zinc-100 px-2 py-0.5 text-xs text-zinc-700">{nombreRubro.get(id)}</span>)
                      ) : (
                        <span className="text-xs text-zinc-400">Sin rubros</span>
                      )}
                      {emisoras > 0 && <span className="text-xs text-zinc-500">· {emisoras} {emisoras === 1 ? "emisora" : "emisoras"}</span>}
                      {soportes > 0 && <span className="text-xs text-zinc-500">· {soportes} {soportes === 1 ? "soporte" : "soportes"}</span>}
                    </div>
                  </td>
                  <td className={`${tdClase} text-right`}><Lapiz href={href} activo={sel} /></td>
                </tr>
              );
            })}
            {!visibles.length && (
              <tr>
                <td colSpan={3} className="px-3 py-6 text-center text-zinc-500">No hay proveedores{estado.q ? ` con “${estado.q}”` : ""}.</td>
              </tr>
            )}
          </tbody>
        </table>
      </div>
    </ListaYPanel>
  );
}

/** Emisoras (Plan de medios) o soportes (Vía pública) de un proveedor, sin precios. */
function Medios({ p, clase, lista }: { p: Proveedor; clase: ClaseMedio; lista: Medio[] }) {
  const ocultos = (
    <>
      <input type="hidden" name="proveedor_id" value={p.id} />
      <input type="hidden" name="clase" value={clase} />
    </>
  );
  const campos = (m?: Medio) =>
    clase === "emisora" ? (
      <>
        <input name="nombre" defaultValue={m?.nombre} required placeholder="Ej. LV12 Radio Independencia" className="input" aria-label="Emisora o canal" />
        <div className="flex gap-2">
          <select name="tipo" defaultValue={m?.tipo ?? "radio"} className="input w-24" aria-label="Radio o TV">
            <option value="radio">Radio</option>
            <option value="tv">TV</option>
          </select>
          <input name="provincia" defaultValue={m?.provincia ?? ""} placeholder="Provincia" className="input" aria-label="Provincia" />
        </div>
      </>
    ) : (
      <>
        <input name="nombre" defaultValue={m?.nombre} required placeholder="Ubicación (ej. Av. Mate de Luna 2400)" className="input" aria-label="Ubicación" />
        <div className="flex gap-2">
          <select name="tipo" defaultValue={m?.tipo ?? TIPOS_SOPORTE[0]} className="input" aria-label="Tipo de soporte">
            {[...TIPOS_SOPORTE, ...(m?.tipo && !TIPOS_SOPORTE.includes(m.tipo) ? [m.tipo] : [])].map((t) => <option key={t}>{t}</option>)}
          </select>
          <input name="medida" defaultValue={m?.medida ?? ""} placeholder="Medida (8 × 3 m)" className="input w-36" aria-label="Medida" />
        </div>
        <input name="provincia" defaultValue={m?.provincia ?? ""} placeholder="Provincia / ciudad" className="input" aria-label="Provincia o ciudad" />
      </>
    );
  return (
    <details className="rounded-md border border-zinc-200" open={lista.length === 0}>
      <summary className="cursor-pointer bg-zinc-50 px-3 py-2 text-sm font-medium">
        {clase === "emisora" ? "Emisoras" : "Soportes"} <span className="font-normal text-zinc-500">({lista.length})</span>
      </summary>
      <div className="space-y-3 p-3">
        {lista.map((m) => (
          <div key={m.id} className="space-y-1.5 border-b border-zinc-100 pb-3">
            <FormAccion action={guardarMedioProveedor} boton="Guardar" variante="sec" className="space-y-1.5">
              <input type="hidden" name="id" value={m.id} />
              {ocultos}
              {campos(m)}
            </FormAccion>
            <FormAccion action={quitarMedioProveedor} boton="Quitar" variante="sec">
              <input type="hidden" name="id" value={m.id} />
            </FormAccion>
          </div>
        ))}
        <FormAccion action={guardarMedioProveedor} boton={clase === "emisora" ? "+ Agregar emisora" : "+ Agregar soporte"} variante="sec" className="space-y-1.5">
          {ocultos}
          {campos()}
        </FormAccion>
      </div>
    </details>
  );
}
