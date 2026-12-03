import { Suspense } from "react";
import { VistaProveedores, type Medio } from "@/components/vista-proveedores";
import { createClient } from "@/lib/supabase/server";

export default function Page() {
  return (
    <div className="space-y-4">
      <h1 className="text-xl font-semibold">Proveedores</h1>
      <p className="text-sm text-zinc-500">
        Tildá los rubros en los que trabaja cada proveedor (puede ser de varias áreas). En un presupuesto, cada línea muestra solo los
        proveedores de su rubro y, aparte, los que todavía no tienen rubros asignados. Destildá Activo para ocultar uno sin perder sus
        presupuestos. A los de Plan de medios se les cargan sus emisoras y a los de Vía pública sus soportes (sin precios: el precio va en
        cada orden o presupuesto).
      </p>
      <Suspense fallback={<p className="text-sm text-zinc-500">Cargando…</p>}>
        <Listado />
      </Suspense>
    </div>
  );
}

async function Listado() {
  const supabase = await createClient();
  const [{ data: proveedores }, { data: rubros }, { data: areas }, medios] = await Promise.all([
    supabase.from("proveedores").select("*, proveedor_rubros(rubro_id)").order("nombre"),
    supabase.from("rubros").select("id, nombre, area_id, modo").eq("activo", true).order("orden"),
    supabase.from("areas").select("id, nombre").order("orden"),
    supabase.from("proveedor_medios").select("*"),
  ]);
  return (
    <VistaProveedores
      proveedores={proveedores ?? []}
      rubros={rubros ?? []}
      areas={areas ?? []}
      // Si la tabla todavía no existe (falta correr el SQL), la página sigue andando sin las listas.
      medios={((medios.error ? [] : medios.data) ?? []) as Medio[]}
    />
  );
}
