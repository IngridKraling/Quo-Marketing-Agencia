import { Suspense } from "react";
import { CuentasVista } from "@/components/cuentas-vista";
import { datosCuentas } from "@/lib/servicios/cuentas";

export default function Page(props: PageProps<"/cuentas">) {
  return (
    <Suspense fallback={<p className="text-sm text-zinc-500">Leyendo Sigma…</p>}>
      <Datos searchParams={props.searchParams} />
    </Suspense>
  );
}

async function Datos({ searchParams }: { searchParams: PageProps<"/cuentas">["searchParams"] }) {
  const sp = await searchParams;
  const tab = sp.tab === "proveedores" ? "proveedores" : "clientes";
  let d: Awaited<ReturnType<typeof datosCuentas>> | null = null;
  let problema = "";
  try {
    d = await datosCuentas();
  } catch (e) {
    problema = e instanceof Error ? e.message : String(e);
  }
  if (d) return <CuentasVista tab={tab} d={d} />;
  return (
    <div className="space-y-2">
      <h1 className="text-xl font-semibold">Cuentas corrientes</h1>
      <p className="card text-sm text-amber-900">No se pudo leer Sigma ({problema}). Probá de nuevo en un rato.</p>
    </div>
  );
}
