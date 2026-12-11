import Link from "next/link";
import { Suspense } from "react";
import { TabClientes } from "@/components/catalogo/tab-clientes";
import { TabConceptos } from "@/components/catalogo/tab-conceptos";
import { TabProveedores } from "@/components/catalogo/tab-proveedores";
import { leerEstado, urlCatalogo, type Pestana } from "@/lib/catalogo";

const TITULOS: Record<Pestana, string> = { conceptos: "Conceptos", proveedores: "Proveedores", clientes: "Clientes" };
const AYUDA: Record<Pestana, string> = {
  conceptos: "Lo que se presupuesta. Tocá ✎ para cambiar algo.",
  proveedores: "Con quién trabajamos y en qué rubros. Tocá ✎ para cambiar algo o cargar emisoras y carteles.",
  clientes: "Clientes y sus marcas. Tocá ✎ para cambiar algo.",
};

export default function Page({ searchParams }: PageProps<"/catalogo">) {
  return (
    <div className="space-y-4">
      <h1 className="text-xl font-semibold">Catálogo</h1>
      <Suspense fallback={<p className="text-sm text-zinc-500">Cargando…</p>}>
        <Contenido searchParams={searchParams} />
      </Suspense>
    </div>
  );
}

async function Contenido({ searchParams }: { searchParams: Promise<Record<string, string | string[] | undefined>> }) {
  const estado = leerEstado(await searchParams);
  return (
    <div className="space-y-3">
      <nav className="flex gap-1 border-b border-zinc-200" aria-label="Secciones del catálogo">
        {(Object.keys(TITULOS) as Pestana[]).map((t) => (
          <Link
            key={t}
            href={urlCatalogo(estado, { tab: t })}
            aria-current={estado.tab === t ? "page" : undefined}
            className={`-mb-px rounded-t-md border px-4 py-2 text-sm ${estado.tab === t ? "border-zinc-200 border-b-white bg-white font-semibold" : "border-transparent text-zinc-500 hover:text-zinc-900"}`}
          >
            {TITULOS[t]}
          </Link>
        ))}
      </nav>
      <p className="text-sm text-zinc-500">{AYUDA[estado.tab]}</p>
      <Suspense key={estado.tab} fallback={<p className="text-sm text-zinc-500">Cargando…</p>}>
        {estado.tab === "conceptos" && <TabConceptos estado={estado} />}
        {estado.tab === "proveedores" && <TabProveedores estado={estado} />}
        {estado.tab === "clientes" && <TabClientes estado={estado} />}
      </Suspense>
    </div>
  );
}
