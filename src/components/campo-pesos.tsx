"use client";

import { useLayoutEffect, useRef, useState } from "react";
import { cursorDespuesDeFormatear, formatearMientrasEscribe, parsearMonto, pesos } from "@/lib/formato";

/** Monto para empezar a editar: "$ 100.000" o "$ 1.234,5" (sin ",00" de más). */
const paraEditar = (valor: number | null) =>
  valor == null ? "" : formatearMientrasEscribe(String(Math.round(valor * 100) / 100).replace(".", ","));

/**
 * Input de monto: se ve como "$ 30.000,00" y, mientras se escribe, ya va poniendo los puntos de miles
 * ("200000" → "$ 200.000"). La coma es para los centavos. Vacío = null.
 */
export function CampoPesos({
  valor,
  onCambio,
  etiqueta,
  placeholder,
  className = "input",
  onSalir,
}: {
  valor: number | null;
  onCambio: (v: number | null) => void;
  etiqueta: string;
  placeholder?: string;
  className?: string;
  /** Al salir del campo (por ejemplo, para guardar). */
  onSalir?: () => void;
}) {
  // Mientras se edita se muestra lo que se escribe, ya formateado; al salir, el monto con sus centavos.
  const [texto, setTexto] = useState<string | null>(null);
  const input = useRef<HTMLInputElement>(null);
  const cursor = useRef<number | null>(null);

  // Después de formatear, el cursor vuelve a quedar donde se estaba escribiendo (no salta al final).
  useLayoutEffect(() => {
    if (cursor.current != null && input.current && document.activeElement === input.current) {
      input.current.setSelectionRange(cursor.current, cursor.current);
    }
    cursor.current = null;
  }, [texto]);

  return (
    <input
      ref={input}
      type="text"
      inputMode="decimal"
      className={`${className} text-right tabular-nums`}
      aria-label={etiqueta}
      placeholder={placeholder}
      value={texto ?? (valor == null ? "" : pesos(valor))}
      onFocus={() => setTexto(paraEditar(valor))}
      onChange={(e) => {
        const escrito = e.target.value;
        const formateado = formatearMientrasEscribe(escrito);
        cursor.current = cursorDespuesDeFormatear(escrito, e.target.selectionStart ?? escrito.length, formateado);
        setTexto(formateado);
        onCambio(parsearMonto(formateado));
      }}
      onBlur={() => {
        setTexto(null);
        onSalir?.();
      }}
    />
  );
}
