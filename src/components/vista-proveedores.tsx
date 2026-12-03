import { guardarMedioProveedor, guardarProveedor, quitarMedioProveedor } from "@/app/actions";
import { FormAccion } from "@/components/form-accion";
import { TIPOS_SOPORTE, type ClaseMedio } from "@/lib/medios-proveedor";
import { alfabetico, ordenarPorNombre } from "@/lib/opciones";

export type Medio = { id: string; proveedor_id: string; clase: ClaseMedio; nombre: string; tipo: string | null; provincia: string | null; medida: string | null };
type Proveedor = { id: string; nombre: string; activo: boolean; proveedor_rubros: { rubro_id: string }[] | null };

/** La pantalla (sin la carga de datos). */
export function VistaProveedores({
  proveedores,
  rubros,
  areas,
  medios: listaMedios,
}: {
  proveedores: Proveedor[];
  rubros: { id: string; nombre: string; area_id: string | null; modo: string | null }[];
  areas: { id: string; nombre: string }[];
  medios: Medio[];
}) {
  // Rubros de Plan de medios (emisoras) y de Vía pública (soportes).
  const rubrosEmisoras = new Set((rubros ?? []).filter((r) => r.modo === "salidas").map((r) => r.id));
  const rubrosSoportes = new Set((rubros ?? []).filter((r) => r.modo === "periodo").map((r) => r.id));
  const mediosDe = (proveedorId: string, clase: ClaseMedio) =>
    listaMedios
      .filter((m) => m.proveedor_id === proveedorId && m.clase === clase)
      .sort((a, b) => alfabetico(a.provincia ?? "", b.provincia ?? "") || alfabetico(a.nombre, b.nombre));
  // De la A a la Z (sin importar tildes ni mayúsculas, OTROS al final).
  ordenarPorNombre<{ nombre?: string | null; email?: string | null }>(proveedores, rubros, areas);
  // Rubros agrupados por área, para tildar en cada proveedor.
  const gruposRubros = [
    { titulo: "Comunes", rubros: (rubros ?? []).filter((r) => !r.area_id) },
    ...(areas ?? []).map((a) => ({ titulo: a.nombre as string, rubros: (rubros ?? []).filter((r) => r.area_id === a.id) })),
  ].filter((g) => g.rubros.length);
  const rubrosProveedor = (marcados: string[], abierto = false) => (
    <details className="text-xs" open={abierto}>
      <summary className="cursor-pointer text-zinc-600">
        Rubros: {marcados.length ? (rubros ?? []).filter((r) => marcados.includes(r.id)).map((r) => r.nombre).join(", ") : <i>sin asignar</i>}
      </summary>
      <div className="mt-2 grid gap-2 sm:grid-cols-2 lg:grid-cols-4">
        {gruposRubros.map((g) => (
          <fieldset key={g.titulo} className="space-y-1">
            <legend className="font-semibold text-zinc-700">{g.titulo}</legend>
            {g.rubros.map((r) => (
              <label key={r.id} className="flex items-center gap-1">
                <input type="checkbox" name="rubros" value={r.id} defaultChecked={marcados.includes(r.id)} /> {r.nombre}
              </label>
            ))}
          </fieldset>
        ))}
      </div>
    </details>
  );
  const activos = (proveedores ?? []).filter((p) => p.activo);
  const inactivos = (proveedores ?? []).filter((p) => !p.activo);
  const camposMedio = (clase: ClaseMedio, m?: Medio) =>
    clase === "emisora" ? (
      <>
        <input name="nombre" defaultValue={m?.nombre} required placeholder="Ej. LV12 Radio Independencia" className="input w-64" aria-label="Emisora o canal" />
        <select name="tipo" defaultValue={m?.tipo ?? "radio"} className="input w-24" aria-label="Radio o TV">
          <option value="radio">Radio</option>
          <option value="tv">TV</option>
        </select>
        <input name="provincia" defaultValue={m?.provincia ?? ""} placeholder="Provincia" className="input w-48" aria-label="Provincia" />
      </>
    ) : (
      <>
        <select name="tipo" defaultValue={m?.tipo ?? TIPOS_SOPORTE[0]} className="input w-48" aria-label="Tipo de soporte">
          {[...TIPOS_SOPORTE, ...(m?.tipo && !TIPOS_SOPORTE.includes(m.tipo) ? [m.tipo] : [])].map((t) => <option key={t}>{t}</option>)}
        </select>
        <input name="provincia" defaultValue={m?.provincia ?? ""} placeholder="Provincia / ciudad" className="input w-44" aria-label="Provincia o ciudad" />
        <input name="nombre" defaultValue={m?.nombre} required placeholder="Ubicación (ej. Av. Mate de Luna 2400)" className="input w-72" aria-label="Ubicación" />
        <input name="medida" defaultValue={m?.medida ?? ""} placeholder="Medida (ej. 8 × 3 m)" className="input w-36" aria-label="Medida" />
      </>
    );
  const seccionMedios = (p: { id: string; nombre: string }, clase: ClaseMedio) => {
    const lista = mediosDe(p.id, clase);
    const ocultos = (
      <>
        <input type="hidden" name="proveedor_id" value={p.id} />
        <input type="hidden" name="clase" value={clase} />
      </>
    );
    return (
      <div className="rounded-md border border-zinc-200">
        <p className="border-b border-zinc-200 bg-zinc-50 px-3 py-2 text-sm font-medium">
          {clase === "emisora" ? "Emisoras" : "Soportes"} de {p.nombre} <span className="font-normal text-zinc-500">({lista.length})</span>
        </p>
        <div className="space-y-2 p-3">
          {lista.map((m) => (
            <div key={m.id} className="flex flex-wrap items-center gap-2">
              <FormAccion action={guardarMedioProveedor} boton="Guardar" variante="sec" className="flex flex-wrap items-center gap-2">
                <input type="hidden" name="id" value={m.id} />
                {ocultos}
                {camposMedio(clase, m)}
              </FormAccion>
              <FormAccion action={quitarMedioProveedor} boton="Quitar" variante="sec">
                <input type="hidden" name="id" value={m.id} />
              </FormAccion>
            </div>
          ))}
          <FormAccion action={guardarMedioProveedor} boton={clase === "emisora" ? "+ Agregar emisora" : "+ Agregar soporte"} variante="sec" className={`flex flex-wrap items-center gap-2 ${lista.length ? "border-t border-zinc-100 pt-2" : ""}`}>
            {ocultos}
            {camposMedio(clase)}
          </FormAccion>
        </div>
      </div>
    );
  };
  const fila = (p: NonNullable<typeof proveedores>[number]) => {
    const marcados = ((p.proveedor_rubros as { rubro_id: string }[] | null) ?? []).map((r) => r.rubro_id);
    return (
      <div key={p.id} className={`space-y-3 rounded-md border border-zinc-200 p-3 ${p.activo ? "" : "opacity-60"}`}>
        <FormAccion action={guardarProveedor} boton="Guardar" variante="sec" className="space-y-2">
          <div className="flex flex-wrap items-center gap-2">
            <input type="hidden" name="id" value={p.id} />
            <input name="nombre" defaultValue={p.nombre} className="input w-64" aria-label="Nombre" />
            <label className="flex items-center gap-1 text-xs"><input type="checkbox" name="activo" defaultChecked={p.activo} /> Activo</label>
          </div>
          {rubrosProveedor(marcados)}
        </FormAccion>
        {marcados.some((r) => rubrosEmisoras.has(r)) && seccionMedios(p, "emisora")}
        {marcados.some((r) => rubrosSoportes.has(r)) && seccionMedios(p, "soporte")}
      </div>
    );
  };

  return (
    <div className="space-y-4">
      <section className="card space-y-2">
        <h2 className="font-medium">Agregar proveedor</h2>
        <FormAccion action={guardarProveedor} boton="Agregar" className="space-y-2">
          <input name="nombre" placeholder="Nombre del proveedor" required className="input w-64" />
          {rubrosProveedor([], true)}
        </FormAccion>
      </section>
      <section className="card space-y-2">
        <h2 className="font-medium">Activos <span className="text-sm font-normal text-zinc-500">({activos.length})</span></h2>
        {activos.length ? activos.map(fila) : <p className="text-sm text-zinc-500">Todavía no hay proveedores.</p>}
      </section>
      {inactivos.length > 0 && (
        <details className="card">
          <summary className="cursor-pointer font-medium">Inactivos <span className="text-sm font-normal text-zinc-500">({inactivos.length})</span></summary>
          <div className="mt-2 space-y-2">{inactivos.map(fila)}</div>
        </details>
      )}
    </div>
  );
}
