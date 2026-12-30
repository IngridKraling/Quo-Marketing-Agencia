"use client";

import { useRouter } from "next/navigation";
import { useEffect, useRef, useState, useTransition } from "react";
import { cruzarSigmaVentas, detallesSigmaVentas, usarFcSigma, type CruceSigmaVentas } from "@/app/actions";
import { fecha, pesos } from "@/lib/formato";
import { toleranciaNeto } from "@/lib/sigma/ventas";

// Una sola lectura de Sigma por página aunque haya varias filas (se reusa 1 minuto).
let enCurso: { cuando: number; promesa: Promise<CruceSigmaVentas> } | null = null;
const leer = (deNuevo = false) => {
  if (deNuevo || !enCurso || Date.now() - enCurso.cuando > 60_000) enCurso = { cuando: Date.now(), promesa: cruzarSigmaVentas() };
  return enCurso.promesa;
};

// El detalle de cada FC (artículos y observación) se pide una vez, al abrir el buscador.
let detallesEnCurso: Promise<Record<number, string>> | null = null;
const leerDetalles = () => (detallesEnCurso ??= detallesSigmaVentas().catch(() => ((detallesEnCurso = null), {})));

type EstadoSigma = { cargando: boolean; datos: CruceSigmaVentas | null; error?: string; recargar: () => void };

/** Lee Sigma una vez al abrir la página: las FC que pueden ser de cada fila de Facturación sin FC. */
export function useSugerenciasSigma(activo = true): EstadoSigma {
  const [vuelta, setVuelta] = useState(0);
  const [estado, setEstado] = useState<Omit<EstadoSigma, "recargar">>({ cargando: activo, datos: null });
  useEffect(() => {
    if (!activo) return;
    let vivo = true;
    leer(vuelta > 0)
      .then((r) => vivo && setEstado({ cargando: false, datos: r, error: r.error }))
      .catch((e) => vivo && setEstado({ cargando: false, datos: null, error: e instanceof Error ? e.message : String(e) }));
    return () => {
      vivo = false;
    };
  }, [activo, vuelta]);
  return {
    ...estado,
    recargar: () => {
      setEstado((e) => ({ ...e, cargando: !e.datos })); // si ya había datos, se siguen viendo mientras relee
      setVuelta((v) => v + 1);
    },
  };
}

/**
 * «🔎 Buscar en Sigma» para una fila sin FC: lista las FC de Sigma que todavía no están en ninguna fila (primero las
 * del cliente; la de monto parecido arriba, en verde). «Usar esta» la anota en la fila y desaparece de la lista.
 */
export function SugerenciaFc({
  filaId,
  importe,
  sigma,
  alUsar,
  abrirAlCargar = false,
}: {
  filaId: string;
  importe?: number;
  sigma: EstadoSigma;
  alUsar?: (fc: string) => void;
  /** Viene desde Pendientes: abre el buscador solo y lleva la pantalla hasta la fila. */
  abrirAlCargar?: boolean;
}) {
  const router = useRouter();
  const [pendiente, empezar] = useTransition();
  const [abierto, setAbierto] = useState(abrirAlCargar);
  const caja = useRef<HTMLDivElement>(null);
  const listo = !!sigma.datos;
  useEffect(() => {
    if (abrirAlCargar && listo) caja.current?.scrollIntoView({ block: "center", behavior: "smooth" });
  }, [abrirAlCargar, listo]);
  const [todos, setTodos] = useState(false);
  const [busca, setBusca] = useState("");
  const [error, setError] = useState("");
  const [detalles, setDetalles] = useState<Record<number, string>>({});
  useEffect(() => {
    if (!abierto) return;
    let vivo = true;
    leerDetalles().then((x) => vivo && setDetalles(x));
    return () => {
      vivo = false;
    };
  }, [abierto]);
  const d = sigma.datos;
  // Mientras lee Sigma, o si no respondió, se avisa (antes el botón no aparecía y no se sabía por qué).
  if (sigma.cargando) return <span className="mt-1 block text-[11px] text-zinc-400">🔎 Buscando en Sigma…</span>;
  if (!d || (sigma.error && !d.libres.length)) {
    return (
      <span className="mt-1 flex flex-wrap items-center gap-1 text-[11px] text-zinc-500">
        Sigma no respondió
        <button type="button" className="rounded border border-zinc-300 px-1.5 py-px font-semibold text-zinc-700 hover:bg-zinc-50" onClick={sigma.recargar}>
          Reintentar
        </button>
      </span>
    );
  }
  if (!(filaId in d.clienteDeFila)) return null;
  const cliente = d.clienteDeFila[filaId];
  const coinciden = new Set((d.sugerencias[filaId] ?? []).map((s) => s.sigmaId));
  const porOc = new Set((d.sugerencias[filaId] ?? []).filter((s) => s.porOc).map((s) => s.sigmaId));
  const parecido = (monto: number) => importe != null && importe > 0 && Math.abs(monto - importe) <= toleranciaNeto(importe);
  const q = busca.trim().toLowerCase();
  const qNum = q.replace(/[.$\s]/g, "").replace(",", ".");
  const lista = d.libres
    .filter((f) => todos || !cliente || cliente.ids.includes(f.clienteId) || porOc.has(f.sigmaId))
    .filter((f) => !q || f.fc.toLowerCase().includes(q) || (qNum && String(f.subtotal).includes(qNum)) || (d.nombreCliente[f.clienteId] ?? "").toLowerCase().includes(q) || (detalles[f.sigmaId] ?? f.detalle).toLowerCase().includes(q))
    .sort(
      (a, b) =>
        Number(porOc.has(b.sigmaId)) - Number(porOc.has(a.sigmaId)) ||
        Number(coinciden.has(b.sigmaId) || parecido(b.subtotal)) - Number(coinciden.has(a.sigmaId) || parecido(a.subtotal)),
    )
    .slice(0, 50);

  const usar = (fc: string, f: string) =>
    empezar(async () => {
      const r = await usarFcSigma(filaId, fc, f);
      if (r && !r.ok) return setError(r.mensaje);
      setAbierto(false);
      alUsar?.(fc);
      sigma.recargar(); // vuelve a cruzar: la FC sale de la lista y, si en Sigma está pagada, la fila queda cobrada
      router.refresh();
    });

  return (
    <div className="mt-1" ref={caja}>
      <button
        type="button"
        className="inline-flex items-center gap-1 whitespace-nowrap rounded-md border border-blue-600 bg-blue-50 px-2 py-0.5 text-xs font-semibold text-blue-700 hover:bg-blue-100"
        onClick={() => setAbierto((v) => !v)}
        aria-expanded={abierto}
      >
        🔎 Buscar en Sigma{coinciden.size ? <span className="rounded-full bg-emerald-600 px-1.5 text-[10px] text-white">{coinciden.size} coincide</span> : null}
      </button>
      {abierto && (
        <div className="relative z-20 mt-1 w-[30rem] max-w-[80vw] rounded-lg border border-zinc-300 bg-white p-2 text-xs shadow-lg">
          <p className="mb-1.5 font-semibold text-zinc-800">Facturas de Sigma sin asociar a ningún presupuesto</p>
          <div className="mb-1.5 flex flex-wrap gap-1">
            {cliente && (
              <button type="button" onClick={() => setTodos(false)} className={`rounded-full border px-2 py-0.5 ${!todos ? "border-zinc-900 bg-zinc-900 text-white" : "border-zinc-300"}`}>
                Solo de {cliente.nombre}{cliente.ids.length === 1 ? ` (${cliente.ids[0]})` : ` (${cliente.ids.length} razones sociales)`}
              </button>
            )}
            <button type="button" onClick={() => setTodos(true)} className={`rounded-full border px-2 py-0.5 ${todos || !cliente ? "border-zinc-900 bg-zinc-900 text-white" : "border-zinc-300"}`}>
              Todos los clientes
            </button>
          </div>
          <input className="input mb-1.5 w-full text-xs" placeholder="Buscar por número, monto, cliente o detalle…" value={busca} onChange={(e) => setBusca(e.target.value)} />
          <div className="max-h-72 space-y-1 overflow-y-auto">
            {lista.map((f) => {
              const ok = coinciden.has(f.sigmaId) || parecido(f.subtotal);
              return (
                <div key={f.sigmaId} className={`flex items-center justify-between gap-2 rounded-md px-2 py-1.5 ${ok ? "border border-emerald-300 bg-emerald-50" : "odd:bg-zinc-50"}`}>
                  <span>
                    <b>{f.fc}</b> · {fecha(f.fecha)} · neto {pesos(f.subtotal)}
                    {ok && <span className="ml-1 whitespace-nowrap rounded-full bg-emerald-600 px-1.5 py-px text-[10px] font-semibold text-white">{porOc.has(f.sigmaId) ? "coincide la OC" : "coincide el monto"}</span>}
                    {(detalles[f.sigmaId] ?? f.detalle) && <span className="block text-zinc-700">{detalles[f.sigmaId] ?? f.detalle}</span>}
                    <span className="block text-zinc-500">
                      {f.pagada ? "Pagada en Sigma" : "Impaga"}
                      {(todos || !cliente || (cliente.ids.length > 1)) && ` · ${d.nombreCliente[f.clienteId] ?? `cliente ${f.clienteId}`}`}
                    </span>
                  </span>
                  <button
                    type="button"
                    className="whitespace-nowrap rounded bg-blue-600 px-2 py-0.5 font-semibold text-white hover:bg-blue-700 disabled:opacity-50"
                    disabled={pendiente}
                    onClick={() => usar(f.fc, f.fecha)}
                  >
                    {pendiente ? "Guardando…" : "Usar esta"}
                  </button>
                </div>
              );
            })}
            {!lista.length && <p className="px-2 py-3 text-center text-zinc-500">{cliente && !todos ? "No hay FC libres de este cliente. Probá con «Todos los clientes»." : "No hay FC libres."}</p>}
          </div>
          <p className="mt-1.5 text-[11px] text-zinc-500">Cuando una FC ya está puesta en otra fila, no aparece más acá.</p>
          {error && <p className="mt-1 text-red-700">{error}</p>}
        </div>
      )}
    </div>
  );
}

/** Para las páginas del servidor: lee Sigma y muestra el buscador de esa fila. */
export function SugerenciaFcSola({ filaId, importe }: { filaId: string; importe?: number }) {
  const sigma = useSugerenciasSigma();
  return <SugerenciaFc filaId={filaId} importe={importe} sigma={sigma} />;
}
