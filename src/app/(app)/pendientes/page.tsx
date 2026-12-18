import { Suspense } from "react";
import { PendientesVista } from "@/components/pendientes-vista";
import { datosPendientes } from "@/lib/servicios/pendientes";

export default function Page() {
  return (
    <Suspense fallback={<p className="text-sm text-zinc-500">Cargando…</p>}>
      <Datos />
    </Suspense>
  );
}

async function Datos() {
  const d = await datosPendientes();
  return <PendientesVista pptos={d.pptos} facturas={d.facturas} compras={d.compras} hoy={d.hoy} />;
}
