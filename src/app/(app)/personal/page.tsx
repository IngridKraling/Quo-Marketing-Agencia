import Link from "next/link";
import { Suspense } from "react";
import { TabLiquidacion } from "@/components/personal/tab-liquidacion";
import { TabPersonas } from "@/components/personal/tab-personas";
import { hoy } from "@/lib/formato";
import { SEDES, type Sede } from "@/lib/personal";

const PESTANAS = [
  { id: "ayudantes", titulo: "Ayudantes" },
  { id: "promotoras", titulo: "Promotoras" },
  { id: "personas", titulo: "Personas y datos bancarios" },
] as const;
type Pestana = (typeof PESTANAS)[number]["id"];

export default function Page({ searchParams }: PageProps<"/personal">) {
  return (
    <div className="space-y-4">
      <div>
        <h1 className="text-xl font-semibold">Personal</h1>
        <p className="text-sm text-zinc-500">
          Liquidación de ayudantes (con las horas de Connecteam), promotoras y fijos. Cada trabajo se imputa a un presupuesto o a Quo (interno), y la
          liquidación sale como factura para Sigma: así el costo llega a cada presupuesto y al Panel.
        </p>
      </div>
      <Suspense fallback={<p className="text-sm text-zinc-500">Cargando…</p>}>
        <Contenido searchParams={searchParams} />
      </Suspense>
    </div>
  );
}

async function Contenido({ searchParams }: { searchParams: Promise<Record<string, string | string[] | undefined>> }) {
  const sp = await searchParams;
  const uno = (k: string) => (Array.isArray(sp[k]) ? sp[k]![0] : (sp[k] as string | undefined));
  const tab = (PESTANAS.some((p) => p.id === uno("tab")) ? uno("tab") : "ayudantes") as Pestana;
  const mes = /^\d{4}-\d{2}$/.test(uno("mes") ?? "") ? uno("mes")! : hoy().slice(0, 7);
  const sede = (SEDES.some((s) => s.id === uno("sede")) ? uno("sede") : "tucuman") as Sede;
  const url = (cambios: Record<string, string>) => `/personal?${new URLSearchParams({ tab, mes, sede, ...cambios })}`;
  return (
    <div className="space-y-4">
      <nav className="flex gap-1 overflow-x-auto border-b border-zinc-200" aria-label="Secciones de Personal">
        {PESTANAS.map((p) => (
          <Link
            key={p.id}
            href={url({ tab: p.id })}
            aria-current={tab === p.id ? "page" : undefined}
            className={`-mb-px whitespace-nowrap rounded-t-md border px-4 py-2 text-sm ${tab === p.id ? "border-zinc-200 border-b-white bg-white font-semibold" : "border-transparent text-zinc-500 hover:text-zinc-900"}`}
          >
            {p.titulo}
          </Link>
        ))}
      </nav>
      <Suspense key={`${tab}-${mes}-${sede}`} fallback={<p className="text-sm text-zinc-500">Cargando…</p>}>
        {tab === "personas" ? (
          <TabPersonas editar={uno("editar") ?? ""} q={uno("q") ?? ""} tipo={uno("tipo") ?? ""} />
        ) : (
          <TabLiquidacion clase={tab} mes={mes} sede={sede} abrir={uno("abrir") ?? ""} />
        )}
      </Suspense>
    </div>
  );
}
