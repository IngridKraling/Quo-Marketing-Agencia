import { SIN_COLOR, esColor } from "@/lib/colores-area";

/** Nombre de un área con su color (puntito + fondo suave del mismo color). */
export function EtiquetaArea({ nombre, color }: { nombre: string | null | undefined; color?: string | null }) {
  if (!nombre) return <span className="text-zinc-400">—</span>;
  const c = esColor(color) ? color : SIN_COLOR;
  return (
    <span
      className="inline-flex items-center gap-1.5 whitespace-nowrap rounded-full px-2 py-0.5 text-xs font-medium"
      style={{ background: `${c}1f`, color: `color-mix(in srgb, ${c} 70%, black)`, boxShadow: `inset 0 0 0 1px ${c}40` }}
    >
      <span className="size-2 shrink-0 rounded-full" style={{ background: c }} aria-hidden />
      {nombre}
    </span>
  );
}
