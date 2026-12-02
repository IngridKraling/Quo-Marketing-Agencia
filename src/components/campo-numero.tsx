"use client";

import { useState } from "react";

/** Número con coma decimal ("0,95"), sin puntos de miles. */
const mostrar = (n: number) => String(Math.round(n * 1e6) / 1e6).replace(".", ",");

/**
 * Lo que se escribe en un número: solo dígitos y una coma decimal. El punto cuenta como coma y, si empieza con
 * coma, se agrega el 0 ("," → "0,", ".95" → "0,95").
 */
export function normalizarNumero(texto: string): string {
  const t = texto.replace(/\./g, ",").replace(/[^\d,]/g, "");
  const coma = t.indexOf(",");
  const limpio = coma < 0 ? t : t.slice(0, coma + 1) + t.slice(coma + 1).replace(/,/g, "");
  return limpio.startsWith(",") ? `0${limpio}` : limpio;
}

/**
 * Input numérico que admite quedar vacío (null). Se escribe con coma o con punto y se muestra con coma
 * (0,95). No usa type="number": según la compu, ese campo toma distinto la coma y el punto y se come el 0.
 */
export function CampoNumero({
  valor,
  onCambio,
  etiqueta,
  placeholder,
  className = "input",
}: {
  valor: number | null;
  onCambio: (v: number | null) => void;
  etiqueta: string;
  placeholder?: string;
  className?: string;
}) {
  // Mientras se edita se muestra lo que se escribe (por ejemplo "0," a mitad de camino); al salir, el número.
  const [texto, setTexto] = useState<string | null>(null);
  return (
    <input
      type="text"
      inputMode="decimal"
      className={className}
      aria-label={etiqueta}
      placeholder={placeholder}
      value={texto ?? (valor == null ? "" : mostrar(valor))}
      onFocus={() => setTexto(valor == null ? "" : mostrar(valor))}
      onChange={(e) => {
        const t = normalizarNumero(e.target.value);
        setTexto(t);
        onCambio(t === "" ? null : Number(t.replace(",", ".")));
      }}
      onBlur={() => setTexto(null)}
    />
  );
}
