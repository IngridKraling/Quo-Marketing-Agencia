"use client";

import { useEffect, useId, useMemo, useRef, useState } from "react";

/** fija: va siempre arriba, sin ordenar (ej. «Todos», «+ Es una persona nueva…»). */
export type OpcionBuscable = { valor: string; texto: string; grupo?: string; fija?: boolean };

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
  valor: valorControlado,
  onCambio,
  placeholder = "— Elegí —",
  className = "",
  disabled = false,
  etiqueta,
  name,
  defaultValor = null,
  required = false,
  title,
  ordenar = true,
}: {
  opciones: OpcionBuscable[];
  /** Con valor + onCambio se maneja desde afuera; en un formulario alcanza con name (y defaultValor). */
  valor?: string | null;
  onCambio?: (valor: string | null) => void;
  placeholder?: string;
  className?: string;
  disabled?: boolean;
  etiqueta?: string;
  name?: string;
  defaultValor?: string | null;
  required?: boolean;
  title?: string;
  /** A → Z (dentro de cada grupo). false para listas que ya tienen su orden (ej. meses). */
  ordenar?: boolean;
}) {
  const id = useId();
  const [propio, setPropio] = useState<string | null>(defaultValor);
  const controlado = valorControlado !== undefined;
  const valor = controlado ? valorControlado : propio;
  const elegida = opciones.find((o) => o.valor === valor) ?? null;
  const [abierto, setAbierto] = useState(false);
  const [texto, setTexto] = useState("");
  const [activo, setActivo] = useState(0);
  const lista = useRef<HTMLUListElement>(null);
  const campo = useRef<HTMLInputElement>(null);
  // La lista va «fija» sobre la pantalla (no adentro de la tabla): así no queda cortada en tablas con scroll.
  const [pos, setPos] = useState<{ top: number; left: number; width: number; alto: number } | null>(null);
  useEffect(() => {
    if (!abierto) return;
    const ubicar = () => {
      const r = campo.current?.getBoundingClientRect();
      if (!r) return;
      // Siempre para abajo; si queda poco lugar, la lista es más corta (y se puede bajar la página).
      const abajo = window.innerHeight - r.bottom - 12;
      const width = Math.max(r.width, 256);
      const left = Math.max(8, Math.min(r.left, window.innerWidth - width - 8));
      setPos({ top: r.bottom + 4, left, width, alto: Math.max(120, Math.min(288, abajo)) });
    };
    ubicar();
    window.addEventListener("scroll", ubicar, true);
    window.addEventListener("resize", ubicar);
    return () => {
      window.removeEventListener("scroll", ubicar, true);
      window.removeEventListener("resize", ubicar);
    };
  }, [abierto]);

  const ordenadas = useMemo(() => {
    if (!ordenar) return opciones;
    const fijas = opciones.filter((o) => o.fija || o.valor === "");
    const resto = opciones.filter((o) => !(o.fija || o.valor === ""));
    const grupos = [...new Set(resto.map((o) => o.grupo ?? ""))];
    resto.sort((a, b) => grupos.indexOf(a.grupo ?? "") - grupos.indexOf(b.grupo ?? "") || a.texto.localeCompare(b.texto, "es", { numeric: true, sensitivity: "base" }));
    return [...fijas, ...resto];
  }, [opciones, ordenar]);

  const filtradas = useMemo(() => {
    const palabras = normalizar(texto).split(/\s+/).filter(Boolean);
    if (!palabras.length) return ordenadas;
    return ordenadas.filter((o) => {
      const t = normalizar(`${o.texto} ${o.grupo ?? ""}`);
      return palabras.every((p) => t.includes(p));
    });
  }, [ordenadas, texto]);

  const abrir = () => {
    if (disabled) return;
    setTexto("");
    setActivo(Math.max(0, filtradas.findIndex((o) => o.valor === valor)));
    setAbierto(true);
  };
  const elegir = (o: OpcionBuscable) => {
    if (!controlado) setPropio(o.valor);
    onCambio?.(o.valor);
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
      {name && <input type="hidden" name={name} value={valor ?? ""} />}
      <input
        ref={campo}
        title={title ?? elegida?.texto}
        required={required && !valor}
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
      {abierto && pos && (
        <ul
          ref={lista}
          id={`${id}-lista`}
          role="listbox"
          style={{ top: pos.top, left: pos.left, width: pos.width, maxHeight: pos.alto }}
          className="fixed z-50 overflow-y-auto rounded-md border border-zinc-300 bg-white py-1 text-left text-sm font-normal text-zinc-900 shadow-lg"
        >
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
