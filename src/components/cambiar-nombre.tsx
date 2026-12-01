"use client";

import { useRouter } from "next/navigation";
import { useState, useTransition } from "react";
import { renombrarPresupuesto } from "@/app/actions";

/** Título del presupuesto con "Cambiar nombre" (para los aprobados, que no se pueden editar). */
export function CambiarNombre({ id, codigo, titulo }: { id: string; codigo: string | null; titulo: string }) {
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
