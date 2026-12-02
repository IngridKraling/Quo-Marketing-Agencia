import { Suspense } from "react";
import { HistorialVista } from "@/components/historial-vista";
import { createClient } from "@/lib/supabase/server";
import { filaHistorial, type FilaHistorial } from "@/lib/historial";
import { hoy } from "@/lib/formato";
import { alfabetico } from "@/lib/opciones";

export default function Page({ searchParams }: PageProps<"/historial">) {
  return (
    <Suspense fallback={<p className="text-sm text-zinc-500">Cargando…</p>}>
      <Datos searchParams={searchParams} />
    </Suspense>
  );
}

async function Datos({ searchParams }: { searchParams: Promise<Record<string, string | string[] | undefined>> }) {
  const sp = await searchParams;
  const conceptoId = typeof sp.concepto === "string" ? sp.concepto : "";
  const supabase = await createClient();
  const { data: conceptos } = await supabase.from("conceptos").select("id, nombre, rubros(nombre)");
  const opciones = (conceptos ?? [])
    .map((c) => ({ id: c.id as string, nombre: c.nombre as string, rubro: (c.rubros as unknown as { nombre: string } | null)?.nombre ?? "" }))
    .sort((a, b) => alfabetico(a.nombre, b.nombre) || alfabetico(a.rubro, b.rubro));

  let filas: FilaHistorial[] = [];
  if (conceptoId) {
    const { data } = await supabase
      .from("presupuesto_lineas")
      .select("*, presupuestos!inner(id, codigo, titulo, estado, fecha_elaboracion, eliminado_at)")
      .eq("concepto_id", conceptoId)
      .eq("presupuestada", true)
      .is("presupuestos.eliminado_at", null);
    filas = (data ?? [])
      .map((l) => {
        const p = l.presupuestos as unknown as { id: string; codigo: string | null; titulo: string; estado: string; fecha_elaboracion: string | null };
        return filaHistorial(l, { id: p.id, codigo: p.codigo, titulo: p.titulo, estado: p.estado, fecha: (p.fecha_elaboracion ?? "").slice(0, 10) });
      })
      .filter((f): f is FilaHistorial => !!f && !!f.fecha);
  }
  return <HistorialVista conceptos={opciones} conceptoId={conceptoId} filas={filas} hoy={hoy()} />;
}
