import type { ReactNode } from "react";

/** Menú «⋯» de una fila: las acciones que se usan poco, para que la fila quede corta. */
export function MenuMas({ children, ancho = "w-48" }: { children: ReactNode; ancho?: string }) {
  return (
    <details className="relative" data-desplegable>
      <summary className="cursor-pointer list-none rounded-md px-1.5 text-lg leading-6 text-zinc-400 hover:bg-zinc-100 hover:text-zinc-700 [&::-webkit-details-marker]:hidden" title="Más opciones">⋯</summary>
      <div className={`absolute right-0 z-30 mt-1 flex ${ancho} flex-col gap-1 rounded-lg border border-zinc-200 bg-white p-1.5 text-left text-xs shadow-lg`}>{children}</div>
    </details>
  );
}
