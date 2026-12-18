"use client";

import { useEffect, useRef, useState } from "react";
import { createPortal } from "react-dom";

/**
 * Proveedor de una línea en un presupuesto APROBADO (el resto está bloqueado): se ve como el campo de siempre y,
 * al tocarlo, abre la lista para elegir otro. Se muestra en un recuadro aparte (portal) porque la tabla del
 * aprobado está deshabilitada.
 */
export function ProveedorAprobado({
  valor,
  delRubro,
  sinAsignar,
  onElegir,
  className = "input min-w-36",
}: {
  valor: string | null;
  delRubro: string[];
  sinAsignar: string[];
  onElegir: (proveedor: string | null) => void;
  className?: string;
}) {
  const ref = useRef<HTMLDivElement>(null);
  const [pos, setPos] = useState<{ top: number; left: number; ancho: number } | null>(null);
  const [otro, setOtro] = useState("");

  useEffect(() => {
    if (!pos) return;
    const cerrar = () => setPos(null);
    window.addEventListener("scroll", cerrar, true);
    window.addEventListener("resize", cerrar);
    return () => {
      window.removeEventListener("scroll", cerrar, true);
      window.removeEventListener("resize", cerrar);
    };
  }, [pos]);

  function abrir() {
    const r = ref.current?.getBoundingClientRect();
    if (!r) return;
    const ancho = Math.max(r.width, 240);
    setOtro("");
    setPos({ top: Math.min(r.bottom + 4, window.innerHeight - 320), left: Math.min(r.left, window.innerWidth - ancho - 8), ancho });
  }
  const elegir = (v: string | null) => {
    setPos(null);
    if ((v ?? null) !== (valor ?? null)) onElegir(v);
  };
  // Escribiendo en «Otro proveedor…» se achica la lista (vienen cientos de Sigma).
  const filtrar = (lista: string[]) => (otro.trim() ? lista.filter((n) => n.toLowerCase().includes(otro.trim().toLowerCase())) : lista);
  const opcion = (n: string) => (
    <button
      key={n}
      type="button"
      className={`block w-full px-3 py-1.5 text-left text-sm hover:bg-zinc-100 ${n === valor ? "font-semibold text-sky-800" : ""}`}
      onClick={() => elegir(n)}
    >
      {n}
    </button>
  );

  return (
    <>
      <div
        ref={ref}
        role="button"
        tabIndex={0}
        aria-label="Proveedor"
        title="Tocá para cambiar el proveedor (el resto del presupuesto aprobado no se toca)"
        className={`${className} flex cursor-pointer items-center justify-between gap-2 bg-white hover:border-zinc-500`}
        onClick={abrir}
        onKeyDown={(e) => (e.key === "Enter" || e.key === " ") && (e.preventDefault(), abrir())}
      >
        <span className="truncate">{valor || <span className="text-zinc-400">— Elegir —</span>}</span>
        <span aria-hidden className="text-xs text-zinc-500">▾</span>
      </div>
      {pos &&
        createPortal(
          <>
            <button type="button" aria-label="Cerrar" className="fixed inset-0 z-40 cursor-default" onClick={() => setPos(null)} />
            <div
              role="listbox"
              className="fixed z-50 max-h-80 overflow-y-auto rounded-md border border-zinc-200 bg-white py-1 shadow-lg"
              style={{ top: pos.top, left: pos.left, width: pos.ancho }}
            >
              <form
                className="sticky top-0 flex gap-1 border-b border-zinc-100 bg-white px-2 pb-2 pt-1"
                onSubmit={(e) => {
                  e.preventDefault();
                  if (otro.trim()) elegir(otro.trim());
                }}
              >
                <input autoFocus className="input text-sm" placeholder="Buscar u otro proveedor…" value={otro} onChange={(e) => setOtro(e.target.value)} aria-label="Otro proveedor" />
                <button className="btn-sec px-2 text-sm" disabled={!otro.trim()}>OK</button>
              </form>
              {filtrar(delRubro).map(opcion)}
              {filtrar(sinAsignar).length > 0 && (
                <>
                  {filtrar(delRubro).length > 0 && <p className="border-t border-zinc-100 px-3 pb-1 pt-2 text-[11px] uppercase tracking-wide text-zinc-400">Otros</p>}
                  {filtrar(sinAsignar).map(opcion)}
                </>
              )}
            </div>
          </>,
          document.body,
        )}
    </>
  );
}
