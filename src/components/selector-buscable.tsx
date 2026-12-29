"use client";

import { useId, useMemo, useRef, useState } from "react";

export type OpcionBuscable = { valor: string; texto: string; grupo?: string };

const normalizar = (s: string) =>
  s
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .toLowerCase();

/**
 * Desplegable en el que se puede escribir para buscar: filtra por todas las palabras (sin importar tildes ni
 * mayúsculas), con flechas + Enter para elegir y Esc para cerrar.
 */
export function SelectorBuscable({
  opciones,
  valor,
  onCambio,
  placeholder = "— Elegí —",
  className = "",
  disabled = false,
  etiqueta,
}: {
  opciones: OpcionBuscable[];
  valor: string | null;
  onCambio: (valor: string | null) => void;
  placeholder?: string;
  className?: string;
  disabled?: boolean;
  etiqueta?: string;
}) {
  const id = useId();
  const elegida = opciones.find((o) => o.valor === valor) ?? null;
  const [abierto, setAbierto] = useState(false);
  const [texto, setTexto] = useState("");
  const [activo, setActivo] = useState(0);
  const lista = useRef<HTMLUListElement>(null);

  const filtradas = useMemo(() => {
    const palabras = normalizar(texto).split(/\s+/).filter(Boolean);
    if (!palabras.length) return opciones;
    return opciones.filter((o) => {
      const t = normalizar(`${o.texto} ${o.grupo ?? ""}`);
      return palabras.every((p) => t.includes(p));
    });
  }, [opciones, texto]);

  const abrir = () => {
    if (disabled) return;
    setTexto("");
    setActivo(Math.max(0, filtradas.findIndex((o) => o.valor === valor)));
    setAbierto(true);
  };
  const elegir = (o: OpcionBuscable) => {
    onCambio(o.valor);
    setAbierto(false);
    setTexto("");
  };
  const mover = (d: number) => {
    const n = Math.min(Math.max(0, activo + d), filtradas.length - 1);
    setActivo(n);
    lista.current?.querySelector(`[data-i="${n}"]`)?.scrollIntoView({ block: "nearest" });
  };

  return (
    <div className="relative">
      <input
        role="combobox"
        aria-expanded={abierto}
        aria-controls={`${id}-lista`}
        aria-label={etiqueta}
        className={`input pr-7 ${className}`}
        disabled={disabled}
        placeholder={elegida ? elegida.texto : placeholder}
        value={abierto ? texto : (elegida?.texto ?? "")}
        onFocus={abrir}
        onClick={() => !abierto && abrir()}
        onBlur={() => setTimeout(() => setAbierto(false), 150)}
        onChange={(e) => {
          setTexto(e.target.value);
          setActivo(0);
          setAbierto(true);
        }}
        onKeyDown={(e) => {
          if (e.key === "ArrowDown") {
            e.preventDefault();
            if (!abierto) abrir();
            else mover(1);
          } else if (e.key === "ArrowUp") {
            e.preventDefault();
            mover(-1);
          } else if (e.key === "Enter" && abierto) {
            e.preventDefault();
            if (filtradas[activo]) elegir(filtradas[activo]);
          } else if (e.key === "Escape") {
            setAbierto(false);
            setTexto("");
          }
        }}
      />
      <span className="pointer-events-none absolute right-2 top-1/2 -translate-y-1/2 text-xs text-zinc-400">▾</span>
      {abierto && (
        <ul ref={lista} id={`${id}-lista`} role="listbox" className="absolute z-30 mt-1 max-h-72 w-full min-w-64 overflow-y-auto rounded-md border border-zinc-300 bg-white py-1 text-sm shadow-lg">
          {filtradas.length === 0 && <li className="px-3 py-1.5 text-zinc-500">No hay ninguna con «{texto}»</li>}
          {filtradas.map((o, i) => (
            <li key={o.valor}>
              {o.grupo && o.grupo !== filtradas[i - 1]?.grupo && <p className="px-3 pb-0.5 pt-2 text-xs font-semibold uppercase tracking-wide text-zinc-500">{o.grupo}</p>}
              <button
                type="button"
                role="option"
                aria-selected={o.valor === valor}
                data-i={i}
                className={`block w-full px-3 py-1 text-left ${i === activo ? "bg-blue-600 text-white" : o.valor === valor ? "bg-blue-50" : "hover:bg-zinc-100"}`}
                onMouseDown={(e) => e.preventDefault()}
                onMouseEnter={() => setActivo(i)}
                onClick={() => elegir(o)}
              >
                {o.texto}
              </button>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}
