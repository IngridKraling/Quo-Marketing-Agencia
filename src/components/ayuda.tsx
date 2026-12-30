/** Explicación que antes iba en un párrafo: ahora aparece al pasar el mouse por la ⓘ (menos texto a la vista). */
export function Ayuda({ texto, className = "" }: { texto: string; className?: string }) {
  return (
    <span
      className={`inline-flex size-4 shrink-0 cursor-help items-center justify-center rounded-full border border-zinc-300 align-middle text-[10px] font-semibold text-zinc-400 hover:border-quo-500 hover:text-quo-600 ${className}`}
      title={texto}
      aria-label={texto}
      role="img"
    >
      i
    </span>
  );
}

/** En lugar de un párrafo explicativo: «ⓘ ¿Cómo funciona?» y el texto al pasar el mouse. */
export function AyudaLinea({ texto, etiqueta = "¿Cómo funciona?", className = "" }: { texto: string; etiqueta?: string; className?: string }) {
  return (
    <p className={`flex w-fit cursor-help items-center gap-1.5 text-xs text-zinc-400 hover:text-zinc-600 ${className}`} title={texto}>
      <Ayuda texto={texto} />
      {etiqueta}
    </p>
  );
}
