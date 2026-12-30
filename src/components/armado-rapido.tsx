"use client";

import { useMemo, useState } from "react";
import type { LineaInput } from "@/app/actions";
import type { Catalogo, Concepto } from "@/lib/servicios/datos";
import { conceptosParaArea, rubrosParaArea } from "@/lib/opciones";
import { lineaDesdeConcepto } from "@/lib/lineas";
import { buscarConceptos, claveConcepto, proponer, type LineaHistorial } from "@/lib/propuesta";
import { pesos } from "@/lib/formato";

/**
 * Arriba de las líneas: un buscador («¿Qué necesitás?») que pone cada cosa en su rubro sola, y lo que suelen llevar
 * los presupuestos parecidos (mismo cliente y área), ya tildado, para agregarlo de una vez.
 */
export function ArmadoRapido({
  cat,
  lineas,
  presupuestoId,
  clienteId,
  areaId,
  historial,
  nombreCliente,
  onAgregar,
}: {
  cat: Catalogo;
  lineas: LineaInput[];
  presupuestoId: string | null;
  clienteId: string | null;
  areaId: string | null;
  historial: LineaHistorial[];
  nombreCliente: string | null;
  onAgregar: (nuevas: LineaInput[]) => void;
}) {
  const [texto, setTexto] = useState("");
  const [abierto, setAbierto] = useState(false);
  const [marcado, setMarcado] = useState(0);
  const [rubroNuevo, setRubroNuevo] = useState("");
  const [hecho, setHecho] = useState("");
  const [quitados, setQuitados] = useState<Set<string>>(() => new Set());
  const [agregados, setAgregados] = useState<Set<string>>(() => new Set());

  const rubros = useMemo(() => rubrosParaArea(cat.rubros, areaId), [cat.rubros, areaId]);
  const nombreRubro = useMemo(() => new Map(cat.rubros.map((r) => [r.id, r.nombre])), [cat.rubros]);
  const conceptos = useMemo(() => {
    const ids = new Set(rubros.map((r) => r.id));
    return conceptosParaArea(cat.conceptos, areaId).filter((c) => ids.has(c.rubro_id));
  }, [cat.conceptos, areaId, rubros]);
  // Lo que no está en el Catálogo va como cosa suelta (solo en este presupuesto) al rubro «Otros» o «Varios», salvo que se elija otro.
  const sinCatalogo = (n: string) => /^(otros|varios)$/i.test(n.normalize("NFD").replace(/[̀-ͯ]/g, "").trim());
  const rubroGenerico = rubros.find((r) => sinCatalogo(r.nombre) && lineas.some((l) => l.rubro_id === r.id))?.id ?? rubros.find((r) => sinCatalogo(r.nombre))?.id ?? "";
  const rubroElegido = rubroNuevo || rubroGenerico;
  const resultados = buscarConceptos(conceptos, texto, (c) => nombreRubro.get(c.rubro_id) ?? "");

  const yaEstan = useMemo(() => new Set(lineas.map(claveConcepto)), [lineas]);
  const { propuestas, parecidos, mismoCliente } = useMemo(
    () => proponer(historial, { clienteId, areaId, presupuestoId, yaEstan }),
    [historial, clienteId, areaId, presupuestoId, yaEstan],
  );
  // Tildadas: las que van en la mitad o más de los parecidos, salvo que se destilden; las otras, si se tildan.
  const tildada = (p: (typeof propuestas)[number]) => (p.tildada ? !quitados.has(p.clave) : agregados.has(p.clave));
  const tildadas = propuestas.filter(tildada);
  const alternar = (clave: string, base: boolean) => {
    const cambiar = (s: Set<string>) => {
      const n = new Set(s);
      if (n.has(clave)) n.delete(clave);
      else n.add(clave);
      return n;
    };
    if (base) setQuitados(cambiar);
    else setAgregados(cambiar);
  };

  function agregarConcepto(c: Concepto) {
    onAgregar([lineaDesdeConcepto(c, c.cantidad_def ?? 1)]);
    setHecho(`✓ ${c.nombre} → ${nombreRubro.get(c.rubro_id) ?? "su rubro"}`);
    setTexto("");
    setAbierto(false);
  }
  function agregarNuevo() {
    if (!texto.trim() || !rubroElegido) return;
    onAgregar([{ ...lineaDesdeConcepto({ id: "", rubro_id: rubroElegido, nombre: texto.trim(), unidad: null, origen: "proveedor", tarifa: null, proveedor: null, markup: null, por_defecto_areas: [], cantidad_def: 1, horas_def: null, dias_def: 1, areas_ocultas: [] }), concepto_id: null }]);
    setHecho(`✓ ${texto.trim()} → ${nombreRubro.get(rubroElegido)} (solo en este presupuesto: completale proveedor y precio)`);
    setTexto("");
    setRubroNuevo("");
    setAbierto(false);
  }
  function agregarPropuestas() {
    onAgregar(tildadas.map((p) => ({ ...p.linea, id: crypto.randomUUID(), observaciones: null })));
    setHecho(`✓ Agregadas ${tildadas.length} ${tildadas.length === 1 ? "línea" : "líneas"}: revisá cantidades y precios`);
  }

  if (!areaId) {
    return <p className="card py-3 text-sm text-zinc-500">Elegí el <b>área</b> para empezar a cargar lo que lleva.</p>;
  }

  return (
    <section className="card space-y-3 border-quo-100">
      <div className="relative">
        <label className="mb-1 block text-sm font-semibold" htmlFor="que-necesitas">
          ¿Qué necesitás? <span className="font-normal text-zinc-500">Escribí y elegí: va solo a su rubro, con proveedor y precio del Catálogo.</span>
        </label>
        <input
          id="que-necesitas"
          className="input border-2 border-quo-500 py-2 text-base"
          placeholder="Ej. promotoras, flete, lona, gorras…"
          autoComplete="off"
          value={texto}
          onChange={(e) => { setTexto(e.target.value); setAbierto(true); setMarcado(0); setHecho(""); }}
          onFocus={() => setAbierto(true)}
          onBlur={() => setTimeout(() => setAbierto(false), 150)}
          onKeyDown={(e) => {
            if (e.key === "ArrowDown") { e.preventDefault(); setMarcado((m) => Math.min(m + 1, resultados.length - 1)); }
            if (e.key === "ArrowUp") { e.preventDefault(); setMarcado((m) => Math.max(m - 1, 0)); }
            if (e.key === "Enter") { e.preventDefault(); if (resultados[marcado]) agregarConcepto(resultados[marcado]); }
            if (e.key === "Escape") setAbierto(false);
          }}
        />
        {abierto && texto.trim() && (
          <div className="absolute inset-x-0 z-30 mt-1 overflow-hidden rounded-xl border border-zinc-200 bg-white shadow-xl" onMouseDown={(e) => e.preventDefault()}>
            {resultados.map((c, i) => (
              <button
                key={c.id}
                type="button"
                className={`grid w-full grid-cols-[1fr_11rem_11rem] items-center gap-3 border-t border-zinc-100 px-3 py-2 text-left text-sm first:border-t-0 ${i === marcado ? "bg-quo-50" : "hover:bg-zinc-50"}`}
                onMouseEnter={() => setMarcado(i)}
                onClick={() => agregarConcepto(c)}
              >
                <span><b className="font-semibold">{c.nombre}</b> <span className="text-xs text-zinc-400">· {nombreRubro.get(c.rubro_id)}</span></span>
                <span className="truncate text-zinc-600">{c.proveedor ?? <span className="text-zinc-300">sin proveedor</span>}</span>
                <span className="whitespace-nowrap text-right tabular-nums text-zinc-600">{c.tarifa != null ? `${pesos(c.tarifa)}${c.unidad ? ` / ${c.unidad.toLowerCase()}` : ""}` : <span className="text-zinc-300">sin precio</span>}</span>
              </button>
            ))}
            <div className="flex flex-wrap items-center gap-2 border-t border-zinc-200 bg-zinc-50 px-3 py-2 text-sm">
              <span className="text-quo-600">＋ {resultados.length ? "¿No es ninguno?" : "No está en el Catálogo:"} agregar «{texto.trim()}» en</span>
              <select className="input w-auto py-1 text-sm" value={rubroElegido} onChange={(e) => setRubroNuevo(e.target.value)} aria-label="Rubro de lo nuevo">
                <option value="">elegí el rubro…</option>
                {rubros.map((r) => <option key={r.id} value={r.id}>{r.nombre}</option>)}
              </select>
              <button type="button" className="btn py-1" disabled={!rubroElegido} onClick={agregarNuevo}>Agregar</button>
            </div>
          </div>
        )}
        {hecho && <p className="mt-1 text-xs text-green-700" role="status">{hecho}</p>}
      </div>

      {propuestas.length > 0 && (
        <details className="rounded-lg border border-zinc-200" open={!presupuestoId && lineas.length <= 3}>
          <summary className="cursor-pointer select-none px-3 py-2 text-sm">
            ✨ <b>Te propongo {propuestas.length} {propuestas.length === 1 ? "cosa" : "cosas"}</b>{" "}
            <span className="text-zinc-500">
              que suelen ir ({parecidos} {parecidos === 1 ? "presupuesto parecido" : "presupuestos parecidos"}
              {mismoCliente && nombreCliente ? ` de ${nombreCliente}` : " del área"})
            </span>
          </summary>
          <ul className="max-h-72 overflow-y-auto border-t border-zinc-100">
            {propuestas.map((p) => (
              <li key={p.clave}>
                <label className="flex cursor-pointer items-center gap-3 border-b border-zinc-50 px-3 py-1.5 text-sm hover:bg-zinc-50">
                  <input type="checkbox" className="size-4 accent-quo-500" checked={tildada(p)} onChange={() => alternar(p.clave, p.tildada)} />
                  <span className="flex-1">
                    <b className="font-medium">{p.concepto}</b> <span className="text-xs text-zinc-400">· {p.rubroId ? nombreRubro.get(p.rubroId) : "sin rubro"}</span>
                  </span>
                  <span className="w-40 truncate text-xs text-zinc-500">{p.linea.proveedor ?? ""}</span>
                  <span className={`rounded-full px-2 py-0.5 text-[11px] font-semibold ${p.tildada ? "bg-amber-100 text-amber-900" : "bg-zinc-100 text-zinc-500"}`}>
                    va en {p.veces} de {p.de}
                  </span>
                </label>
              </li>
            ))}
          </ul>
          <div className="flex items-center gap-3 px-3 py-2">
            <button type="button" className="btn" disabled={!tildadas.length} onClick={agregarPropuestas}>
              Agregar {tildadas.length} {tildadas.length === 1 ? "tildada" : "tildadas"}
            </button>
            <span className="text-xs text-zinc-500">Vienen con el proveedor, el precio y las cantidades de la última vez.</span>
          </div>
        </details>
      )}
    </section>
  );
}
