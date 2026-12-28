"use client";

import { useRouter } from "next/navigation";
import { useRef, useState, useTransition } from "react";
import { importarPersonas } from "@/app/acciones-personal";
import type { Resultado } from "@/app/actions";
import { personasDeExcel } from "@/lib/personal";
import { leerXlsx } from "@/lib/xlsx-leer";

/** Sube el Excel de liquidación y carga (o completa) las personas con sus datos bancarios. */
export function SubirDatos() {
  const router = useRouter();
  const input = useRef<HTMLInputElement>(null);
  const [r, setR] = useState<Resultado>(null);
  const [pendiente, empezar] = useTransition();
  const subir = (archivo: File) =>
    empezar(async () => {
      setR(null);
      try {
        const res = await importarPersonas(personasDeExcel(leerXlsx(new Uint8Array(await archivo.arrayBuffer()))));
        setR(res);
        if (res?.ok) router.refresh();
      } catch (e) {
        setR({ ok: false, mensaje: e instanceof Error ? e.message : String(e) });
      } finally {
        if (input.current) input.current.value = "";
      }
    });
  return (
    <span className="flex flex-wrap items-center gap-2">
      {r && <span className={`text-sm ${r.ok ? "text-green-700" : "text-red-700"}`}>{r.mensaje}</span>}
      <input ref={input} type="file" accept=".xlsx" className="hidden" onChange={(e) => e.target.files?.[0] && subir(e.target.files[0])} />
      <button type="button" className="btn-sec" disabled={pendiente} onClick={() => input.current?.click()} title="Hojas «Datos Ayudantes» y «Datos Promotoras» del Excel de liquidación">
        {pendiente ? "Cargando…" : "⬆ Subir Excel de datos"}
      </button>
    </span>
  );
}

/** Texto que se copia al tocarlo (CBU, alias). */
export function Copiar({ texto }: { texto: string }) {
  const [ok, setOk] = useState(false);
  return (
    <button
      type="button"
      className="whitespace-nowrap text-left hover:underline"
      title="Copiar"
      onClick={async () => {
        try {
          await navigator.clipboard.writeText(texto);
          setOk(true);
          setTimeout(() => setOk(false), 1200);
        } catch {
          /* sin permiso para copiar: no pasa nada */
        }
      }}
    >
      {texto} <span className="text-xs text-zinc-400">{ok ? "✓ copiado" : "⧉"}</span>
    </button>
  );
}
