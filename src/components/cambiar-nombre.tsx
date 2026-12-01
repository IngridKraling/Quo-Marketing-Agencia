"use client";

import { useRouter } from "next/navigation";
import { useState, useTransition } from "react";
import { renombrarPresupuesto } from "@/app/actions";

/** Título del presupuesto con "Cambiar nombre" (para los aprobados, que no se pueden editar). */
export function CambiarNombre({
  id,
  codigo,
  titulo,
  como = "titulo",
}: {
  id: string;
  codigo: string | null;
  titulo: string;
  /** "titulo": el encabezado de la página; "campo": el campo "Proyecto / evento" del presupuesto. */
  como?: "titulo" | "campo";
}) {
  const router = useRouter();
  const [editando, setEditando] = useState(false);
  const [valor, setValor] = useState(titulo);
  const [errorMsg, setErrorMsg] = useState("");
  const [pendiente, startTransition] = useTransition();

  const guardar = () =>
    startTransition(async () => {
      const r = await renombrarPresupuesto(id, valor);
      if (r?.ok) {
        setEditando(false);
        setErrorMsg("");
        router.refresh();
      } else setErrorMsg(r?.mensaje ?? "No se pudo cambiar el nombre");
    });

  if (!editando && como === "campo") {
    return (
      <button
        type="button"
        className="input mt-1 flex items-center justify-between gap-2 text-left hover:border-zinc-500"
        title="Cambiar el nombre (el resto del presupuesto aprobado no se toca)"
        onClick={() => { setValor(titulo); setEditando(true); }}
      >
        <span className="truncate">{titulo}</span>
        <span className="shrink-0 text-xs text-zinc-500 underline">Cambiar nombre</span>
      </button>
    );
  }
  if (editando && como === "campo") {
    return (
      <div className="mt-1 flex flex-wrap items-center gap-2">
        <input
          className="input min-w-0 flex-1"
          value={valor}
          onChange={(e) => setValor(e.target.value)}
          onKeyDown={(e) => {
            if (e.key === "Enter") { e.preventDefault(); guardar(); }
            if (e.key === "Escape") setEditando(false);
          }}
          aria-label="Nombre del presupuesto"
          autoFocus
        />
        <button type="button" className="btn" onClick={guardar} disabled={pendiente}>{pendiente ? "Guardando…" : "Guardar"}</button>
        <button type="button" className="btn-sec" onClick={() => setEditando(false)} disabled={pendiente}>Cancelar</button>
        {errorMsg && <span className="w-full text-sm text-red-700">{errorMsg}</span>}
      </div>
    );
  }
  if (!editando) {
    return (
      <div className="flex flex-wrap items-baseline gap-3">
        <h1 className="text-xl font-semibold">{codigo} · {titulo}</h1>
        <button type="button" className="text-sm text-zinc-500 underline hover:text-zinc-900" onClick={() => { setValor(titulo); setEditando(true); }}>
          Cambiar nombre
        </button>
      </div>
    );
  }
  return (
    <form className="flex flex-wrap items-center gap-2" onSubmit={(e) => { e.preventDefault(); guardar(); }}>
      <span className="text-xl font-semibold">{codigo} ·</span>
      <input className="input w-80 text-base" value={valor} onChange={(e) => setValor(e.target.value)} aria-label="Nombre del presupuesto" autoFocus />
      <button className="btn" disabled={pendiente}>{pendiente ? "Guardando…" : "Guardar"}</button>
      <button type="button" className="btn-sec" onClick={() => setEditando(false)} disabled={pendiente}>Cancelar</button>
      {errorMsg && <span className="text-sm text-red-700">{errorMsg}</span>}
    </form>
  );
}
