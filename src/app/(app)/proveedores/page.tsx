import { Suspense } from "react";
import { guardarProveedor } from "@/app/actions";
import { FormAccion } from "@/components/form-accion";
import { createClient } from "@/lib/supabase/server";
import { ordenarPorNombre } from "@/lib/opciones";

export default function Page() {
  return (
    <div className="space-y-4">
      <h1 className="text-xl font-semibold">Proveedores</h1>
      <p className="text-sm text-zinc-500">
        Tildá los rubros en los que trabaja cada proveedor (puede ser de varias áreas). En un presupuesto, cada línea muestra solo los
        proveedores de su rubro y, aparte, los que todavía no tienen rubros asignados. Destildá Activo para ocultar uno sin perder sus
        presupuestos.
      </p>
      <Suspense fallback={<p className="text-sm text-zinc-500">Cargando…</p>}>
        <Listado />
      </Suspense>
    </div>
  );
}

async function Listado() {
  const supabase = await createClient();
  const [{ data: proveedores }, { data: rubros }, { data: areas }] = await Promise.all([
    supabase.from("proveedores").select("*, proveedor_rubros(rubro_id)").order("nombre"),
    supabase.from("rubros").select("id, nombre, area_id").eq("activo", true).order("orden"),
    supabase.from("areas").select("id, nombre").order("orden"),
  ]);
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
  const fila = (p: NonNullable<typeof proveedores>[number]) => (
    <FormAccion key={p.id} action={guardarProveedor} boton="Guardar" variante="sec" className={`space-y-2 rounded-md border border-zinc-200 p-3 ${p.activo ? "" : "opacity-60"}`}>
      <div className="flex flex-wrap items-center gap-2">
        <input type="hidden" name="id" value={p.id} />
        <input name="nombre" defaultValue={p.nombre} className="input w-64" aria-label="Nombre" />
        <label className="flex items-center gap-1 text-xs"><input type="checkbox" name="activo" defaultChecked={p.activo} /> Activo</label>
      </div>
      {rubrosProveedor(((p.proveedor_rubros as { rubro_id: string }[] | null) ?? []).map((r) => r.rubro_id))}
    </FormAccion>
  );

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
