import Link from "next/link";
import type { ReactNode } from "react";

/** Casilla con forma de botón: gris apagada, negra prendida. */
export function ChipCheck({ name, value, checked, children }: { name: string; value: string; checked: boolean; children: ReactNode }) {
  return (
    <label className="cursor-pointer select-none">
      <input type="checkbox" name={name} value={value} defaultChecked={checked} className="peer sr-only" />
      <span className="inline-block rounded-full border border-zinc-300 bg-white px-2.5 py-0.5 text-xs text-zinc-700 peer-checked:border-zinc-900 peer-checked:bg-zinc-900 peer-checked:text-white peer-focus-visible:ring-2 peer-focus-visible:ring-zinc-400">
        {children}
      </span>
    </label>
  );
}

/** Panel de la derecha donde se edita lo que tocaste en la lista. */
export function Panel({ titulo, cerrar, children }: { titulo: string; cerrar: string; children: ReactNode }) {
  return (
    <aside className="card space-y-4 shadow-lg lg:sticky lg:top-4 lg:max-h-[calc(100vh-2rem)] lg:overflow-y-auto">
      <div className="flex items-start justify-between gap-2">
        <h2 className="text-base font-semibold">{titulo}</h2>
        <Link href={cerrar} scroll={false} className="px-1 text-lg leading-none text-zinc-400 hover:text-zinc-900" aria-label="Cerrar">
          ✕
        </Link>
      </div>
      {children}
    </aside>
  );
}

/** Campo con su etiqueta arriba. */
export function Campo({ etiqueta, ayuda, children }: { etiqueta: ReactNode; ayuda?: ReactNode; children: ReactNode }) {
  return (
    <div className="space-y-1">
      <p className="text-xs text-zinc-500">{etiqueta}</p>
      {children}
      {ayuda && <p className="text-xs text-zinc-400">{ayuda}</p>}
    </div>
  );
}

/** Lista + panel: con algo abierto, el panel va a la derecha (en el celular, arriba). */
export function ListaYPanel({ panel, children }: { panel: ReactNode; children: ReactNode }) {
  return (
    <div className={panel ? "grid items-start gap-4 lg:grid-cols-[minmax(0,1fr)_420px]" : ""}>
      {panel && <div className="lg:order-2">{panel}</div>}
      <div className="min-w-0 lg:order-1">{children}</div>
    </div>
  );
}

/** Lápiz para abrir una fila en el panel. */
export function Lapiz({ href, activo }: { href: string; activo?: boolean }) {
  return (
    <Link href={href} scroll={false} className={`px-1 ${activo ? "text-zinc-900" : "text-zinc-400 hover:text-zinc-900"}`} aria-label="Editar">
      ✎
    </Link>
  );
}

export const thClase = "border-b border-zinc-200 bg-zinc-50 px-3 py-2 text-left text-xs font-medium text-zinc-500";
export const tdClase = "border-b border-zinc-100 px-3 py-2";
