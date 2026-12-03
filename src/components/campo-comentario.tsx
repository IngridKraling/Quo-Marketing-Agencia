"use client";

import { useRef, useState } from "react";

/**
 * Comentario en una celda angosta: al pasar el mouse muestra el texto completo en un recuadro (posición fija, así
 * no lo corta el scroll de la tabla). Mientras se escribe, el recuadro se oculta.
 */
export function CampoComentario({
  valor,
  onCambio,
  onSalir,
  etiqueta = "Comentarios",
  className = "input min-w-40",
  lista,
  placeholder,
}: {
  /** id de un datalist con opciones para elegir. */
  lista?: string;
  placeholder?: string;
  valor: string;
  onCambio: (v: string) => void;
  onSalir?: () => void;
  etiqueta?: string;
  className?: string;
}) {
  const ref = useRef<HTMLInputElement>(null);
  const [pos, setPos] = useState<{ top: number; left: number; arriba: boolean } | null>(null);
  const [escribiendo, setEscribiendo] = useState(false);

  function mostrar() {
    const r = ref.current?.getBoundingClientRect();
    if (!r || !valor.trim()) return;
    const ancho = 320;
    // Abajo del campo; si no entra en la pantalla, arriba. Alineado a la derecha del campo sin salirse.
    const arriba = r.bottom + 160 > window.innerHeight;
    setPos({ top: arriba ? r.top - 6 : r.bottom + 6, left: Math.max(8, Math.min(r.right - ancho, window.innerWidth - ancho - 8)), arriba });
  }

  return (
    <>
      <input
        ref={ref}
        className={className}
        aria-label={etiqueta}
        list={lista}
        placeholder={placeholder}
        value={valor}
        onMouseEnter={mostrar}
        onMouseLeave={() => setPos(null)}
        onFocus={() => setEscribiendo(true)}
        onChange={(e) => onCambio(e.target.value)}
        onBlur={() => {
          setEscribiendo(false);
          onSalir?.();
        }}
      />
      {pos && !escribiendo && (
        <div
          role="tooltip"
          className="pointer-events-none fixed z-50 w-80 whitespace-pre-wrap break-words rounded-md bg-zinc-900 px-3 py-2 text-xs leading-relaxed text-white shadow-lg"
          style={{ top: pos.top, left: pos.left, transform: pos.arriba ? "translateY(-100%)" : undefined }}
        >
          {valor}
        </div>
      )}
    </>
  );
}
