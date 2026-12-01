import Link from "next/link";
import { Suspense } from "react";
import { AccionesPapelera } from "@/components/acciones-papelera";
import { createClient } from "@/lib/supabase/server";
import { fecha } from "@/lib/formato";

export default function Page() {
  return (
    <div className="space-y-4">
      <div>
        <Link href="/presupuestos" className="text-sm text-zinc-500 underline">← Presupuestos</Link>
        <h1 className="mt-1 text-xl font-semibold">Papelera</h1>
        <p className="text-sm text-zinc-500">
          Presupuestos eliminados. No aparecen en Presupuestos, Facturación ni Panel. <b>Restaurar</b> los devuelve tal como estaban;
          <b> Borrar definitivamente</b> no se puede deshacer.
        </p>
      </div>
      <Suspense fallback={<p className="text-sm text-zinc-500">Cargando…</p>}>
        <Listado />
      </Suspense>
    </div>
  );
}

async function Listado() {
  const supabase = await createClient();
  const [{ data, error }, { data: usuarios }] = await Promise.all([
    supabase
      .from("presupuestos")
      .select("id, codigo, titulo, marca, estado, eliminado_at, eliminado_por, clientes(nombre), areas(nombre)")
      .not("eliminado_at", "is", null)
      .order("eliminado_at", { ascending: false }),
    supabase.from("usuarios").select("id, nombre, email"),
  ]);
  if (error) return <p className="text-red-700">{error.message}</p>;
  if (!data.length) return <p className="card text-sm text-zinc-500">La Papelera está vacía.</p>;
  const quien = (id: string | null) => {
    const u = usuarios?.find((x) => x.id === id);
    return u ? u.nombre || u.email : "—";
  };

  return (
    <div className="card overflow-x-auto p-0">
      <table className="w-full min-w-[900px]">
        <thead>
          <tr>
            <th className="th">ID</th>
            <th className="th">Proyecto</th>
            <th className="th">Cliente / marca</th>
            <th className="th">Área</th>
            <th className="th">Eliminado</th>
            <th className="th" />
          </tr>
        </thead>
        <tbody>
          {data.map((p) => (
            <tr key={p.id}>
              <td className="td whitespace-nowrap font-mono text-xs">
                <Link className="underline" href={`/presupuestos/${p.id}`}>{p.codigo ?? "—"}</Link>
              </td>
              <td className="td font-medium">{p.titulo}</td>
              <td className="td">{[(p.clientes as unknown as { nombre: string } | null)?.nombre, p.marca].filter(Boolean).join(" · ") || "—"}</td>
              <td className="td">{(p.areas as unknown as { nombre: string } | null)?.nombre ?? "—"}</td>
              <td className="td whitespace-nowrap text-sm">
                {fecha(p.eliminado_at)} <span className="text-zinc-500">· {quien(p.eliminado_por)}</span>
              </td>
              <td className="td"><AccionesPapelera id={p.id} nombre={`${p.codigo ?? ""} · ${p.titulo}`} /></td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}
