"use client";

import { EtiquetaArea } from "@/components/etiqueta-area";
import Link from "next/link";
import { useMemo, useState, useTransition } from "react";
import { useRouter, useSearchParams } from "next/navigation";
import { SugerenciaFc, useSugerenciasSigma } from "@/components/sugerencia-sigma";
import { SelectorBuscable } from "@/components/selector-buscable";
import {
  dividirFacturaPresupuesto,
  registrarPedidoOC,
  guardarFacturaPresupuesto,
  quitarParteFacturaPresupuesto,
  type FacturaInput,
} from "@/app/actions";
import { CampoPesos } from "@/components/campo-pesos";
import { CampoComentario } from "@/components/campo-comentario";
import { VolverAlPanel } from "@/components/volver-al-panel";
import { descargarXlsx, type ColumnaExcel } from "@/lib/excel";
import { hoy } from "@/lib/formato";
import { pesos } from "@/lib/formato";
import { alfabetico } from "@/lib/opciones";
import { PRIMER_MES } from "@/lib/panel";
import { importeConSumados, type Sumado } from "@/lib/agregados";

export type FilaFactura = {
  id: string;
  orden: number;
  presupuestoId: string;
  codigo: string | null;
  cliente: string | null;
  marca: string | null;
  titulo: string;
  area: string | null;
  areaColor?: string | null;
  /** Venta neta del presupuesto: las partes tienen que sumar esto. */
  ventaPresupuesto: number;
  importe: number;
  periodo: string; // AAAA-MM o ""
  /** Primer mes en que se puede facturar (AAAA-MM): el de elaboración del presupuesto. */
  mesMinimo?: string | null;
  oc: string;
  fc: string;
  fcEnviada: boolean;
  pagada: boolean;
  comentarios: string;
  /** Días en que se le pidió la OC al cliente (AAAA-MM-DD). */
  ocPedidos?: string[];
  /** Agregados aprobados que se suman a esta fila (van en la misma OC y FC). */
  sumados?: Sumado[];
};

const detalle = (f: FilaFactura) => [f.cliente, f.marca, f.titulo].filter(Boolean).join(" · ");
const facturada = (f: FilaFactura) => !!f.fc.trim();
const aInput = (f: FilaFactura): FacturaInput => ({
  importe_neto: f.importe,
  periodo: f.periodo || null,
  oc_numero: f.oc || null,
  fc_numero: f.fc || null,
  fc_enviada: f.fcEnviada,
  pagada: f.pagada,
  comentarios: f.comentarios || null,
});

const MESES = ["Ene", "Feb", "Mar", "Abr", "May", "Jun", "Jul", "Ago", "Sep", "Oct", "Nov", "Dic"];
/** "2026-11" → "Nov 26". */
const nombreMes = (aaaamm: string) => `${MESES[Number(aaaamm.slice(5, 7)) - 1]} ${aaaamm.slice(2, 4)}`;
/** Opciones de período: del mes que viene hacia atrás, hasta enero 2026 (antes no hay datos). */
function opcionesMes(hoy = new Date()) {
  return Array.from({ length: 18 }, (_, i) => {
    const d = new Date(hoy.getFullYear(), hoy.getMonth() + 1 - i, 1);
    const valor = `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}`;
    return { valor, nombre: nombreMes(valor) };
  }).filter((m) => m.valor >= PRIMER_MES);
}

type Columna = "periodo" | "area" | "cliente" | "marca" | "detalle" | "importe" | "oc" | "fc" | "fcEnviada" | "pagada";

const COLUMNAS: { col: Columna; titulo: string; clase?: string; numero?: boolean }[] = [
  { col: "periodo", titulo: "Período", clase: "w-24" },
  { col: "area", titulo: "Área" },
  { col: "cliente", titulo: "Cliente", clase: "min-w-36" },
  { col: "marca", titulo: "Marca" },
  { col: "detalle", titulo: "Detalle", clase: "min-w-40" },
  { col: "importe", titulo: "Importe neto", numero: true },
  { col: "oc", titulo: "OC N°", clase: "w-32" },
  { col: "fc", titulo: "FC N°", clase: "w-36" },
  { col: "fcEnviada", titulo: "FC enviada", clase: "w-28" },
  { col: "pagada", titulo: "Estado de pago", clase: "w-28" },
];

/** Columnas que se muestran dentro de otra (marca y área debajo del cliente), para que la tabla entre sin barra al costado. */
const JUNTO_A: Partial<Record<Columna, Columna>> = { marca: "cliente", area: "cliente", pagada: "fcEnviada" };

/** Valor con el que se ordena cada columna (null = sin dato, va siempre al final). */
function valorOrden(f: FilaFactura, col: Columna): string | number | null {
  switch (col) {
    case "detalle": return f.titulo || null;
    case "fcEnviada": return f.fcEnviada ? "Sí" : "No";
    case "pagada": return f.pagada ? "Pagada" : "Pendiente";
    case "importe": return importeConSumados(f);
    default: {
      const v = f[col];
      return typeof v === "string" ? v.trim() || null : v;
    }
  }
}

const SI_NO = "rounded-md border px-2 py-1 text-xs font-medium";
const VERDE = "bg-green-100 text-green-800 border-green-300";
const AMBAR = "bg-amber-50 text-amber-800 border-amber-200";
/** Campo de una fila facturada (congelada): se ve, pero no se edita. */
const BLOQUEADO = "block whitespace-nowrap rounded-md border border-zinc-200 bg-zinc-100 px-2.5 py-1.5 text-sm text-zinc-600";

type Mostrar = "todo" | "pendiente" | "facturado" | "sin-cobrar";

export function TablaFacturacion({ filas: iniciales }: { filas: FilaFactura[] }) {
  const router = useRouter();
  // FC que ya están en Sigma y pueden ser de cada fila sin FC.
  const sigma = useSugerenciasSigma();
  const [filas, setFilas] = useState(iniciales);
  // Lo que se escribió y todavía no se guardó (por fila). Cuando llegan datos nuevos del servidor (por ejemplo,
  // al guardar otro campo), esto se mantiene: si no, se borraría lo que se está escribiendo.
  const [sinGuardar, setSinGuardar] = useState<Record<string, Partial<FilaFactura>>>({});
  // Cuando el servidor manda datos nuevos (después de guardar o de dividir), la tabla se actualiza.
  const [recibidas, setRecibidas] = useState(iniciales);
  if (recibidas !== iniciales) {
    setRecibidas(iniciales);
    setFilas(iniciales.map((f) => (sinGuardar[f.id] ? { ...f, ...sinGuardar[f.id] } : f)));
  }
  // Los filtros pueden venir en la URL (desde el Panel): ?mostrar=sin-cobrar&periodo=2026-11&area=BTL&cliente=CCU
  const params = useSearchParams();
  const desdeUrl = () => ({
    cliente: params.get("cliente") ?? "",
    area: params.get("area") ?? "",
    periodo: params.get("periodo") ?? "",
    mostrar: (["pendiente", "facturado", "sin-cobrar", "todo"].includes(params.get("mostrar") ?? "") ? params.get("mostrar") : "todo") as Mostrar,
  });
  const [cliente, setCliente] = useState(() => desdeUrl().cliente);
  const [area, setArea] = useState(() => desdeUrl().area);
  const [marca, setMarca] = useState("");
  const [periodo, setPeriodo] = useState(() => desdeUrl().periodo);
  const [mostrar, setMostrar] = useState<Mostrar>(() => desdeUrl().mostrar);
  // Si se vuelve a entrar con otros filtros en la URL (la pantalla queda en memoria), se aplican.
  // Desde Pendientes («¿Ya la facturé?»): ?q=BTL-CCU-004&fila=<id> busca ese presupuesto y abre «Buscar en Sigma» en esa fila.
  const [texto, setTexto] = useState(() => params.get("q") ?? "");
  const [filaUrl, setFilaUrl] = useState<string | null>(() => params.get("fila"));
  const [url, setUrl] = useState(params.toString());
  if (url !== params.toString()) {
    const d = desdeUrl();
    setUrl(params.toString());
    setCliente(d.cliente);
    setArea(d.area);
    setPeriodo(d.periodo);
    setMostrar(d.mostrar);
    setMarca("");
    setTexto(params.get("q") ?? "");
    setFilaUrl(params.get("fila"));
  }
  const [aviso, setAviso] = useState<{ ok: boolean; texto: string } | null>(null);
  const [verDetalle, setVerDetalle] = useState(false);
  const [copiado, setCopiado] = useState("");
  const [orden, setOrden] = useState<{ col: Columna; asc: boolean } | null>(null);
  const [, startTransition] = useTransition();
  const [meses] = useState(() => opcionesMes());
  // Los filtros usan el FC N° ya guardado: si no, al escribirlo la fila desaparecería antes de guardarse.
  const [fcGuardado, setFcGuardado] = useState<Record<string, string>>(() => Object.fromEntries(iniciales.map((f) => [f.id, f.fc])));
  const [fcRecibidos, setFcRecibidos] = useState(iniciales);
  if (fcRecibidos !== iniciales) {
    setFcRecibidos(iniciales);
    setFcGuardado(Object.fromEntries(iniciales.map((f) => [f.id, f.fc])));
  }
  const facturadaGuardada = (f: FilaFactura) => !!fcGuardado[f.id]?.trim();
  // Con FC guardada la fila queda congelada (período, importe, OC y FC); "Modificar" la destraba con un aviso.
  const [destrabadas, setDestrabadas] = useState<Set<string>>(() => new Set());
  const [aDestrabar, setADestrabar] = useState<FilaFactura | null>(null);
  const congelada = (f: FilaFactura) => facturadaGuardada(f) && !destrabadas.has(f.id);
  const trabar = (id: string, si: boolean) =>
    setDestrabadas((prev) => {
      const n = new Set(prev);
      if (si) n.delete(id);
      else n.add(id);
      return n;
    });

  // Marcas: las del cliente elegido (o todas si no hay cliente).
  const marcas = useMemo(
    () => [...new Set(iniciales.filter((f) => !cliente || f.cliente === cliente).map((f) => f.marca).filter((m): m is string => !!m))].sort(alfabetico),
    [iniciales, cliente],
  );
  const areas = useMemo(() => [...new Set(iniciales.map((f) => f.area).filter((a): a is string => !!a))].sort(alfabetico), [iniciales]);
  // Períodos cargados (el más nuevo primero), más el de la URL si todavía no tiene filas.
  const periodos = useMemo(
    () => [...new Set([...iniciales.map((f) => f.periodo), periodo].filter(Boolean))].sort().reverse(),
    [iniciales, periodo],
  );
  const clientes = useMemo(() => [...new Set(iniciales.map((f) => f.cliente).filter((c): c is string => !!c))].sort(alfabetico), [iniciales]);

  // Sin orden elegido: partes del mismo presupuesto juntas, presupuestos por código. El orden por columna usa
  // lo ya guardado (iniciales), para que la fila no salte de lugar mientras se escribe.
  const guardadas = useMemo(() => new Map(iniciales.map((f) => [f.id, f])), [iniciales]);
  const visibles = useMemo(() => {
    const t = texto.trim().toLowerCase();
    const porCodigo = (a: FilaFactura, b: FilaFactura) => alfabetico(a.codigo ?? "", b.codigo ?? "") || a.orden - b.orden;
    const porColumna = (a: FilaFactura, b: FilaFactura) => {
      if (!orden) return 0;
      const va = valorOrden(guardadas.get(a.id) ?? a, orden.col);
      const vb = valorOrden(guardadas.get(b.id) ?? b, orden.col);
      if (va == null || vb == null) return va == null ? (vb == null ? 0 : 1) : -1;
      const c = typeof va === "number" && typeof vb === "number" ? va - vb : alfabetico(String(va), String(vb));
      return orden.asc ? c : -c;
    };
    return filas
      .filter(
        (f) =>
          (!cliente || f.cliente === cliente) &&
          (!area || f.area === area) &&
          (!marca || f.marca === marca) &&
          (!periodo || f.periodo === periodo) &&
          (mostrar === "todo" ||
            (mostrar === "pendiente" && !facturadaGuardada(f)) ||
            (mostrar === "facturado" && facturadaGuardada(f)) ||
            (mostrar === "sin-cobrar" && facturadaGuardada(f) && !f.pagada)) &&
          (!t || `${f.codigo} ${detalle(f)} ${f.oc} ${f.fc}`.toLowerCase().includes(t)),
      )
      .sort((a, b) => porColumna(a, b) || porCodigo(a, b));
    // eslint-disable-next-line react-hooks/exhaustive-deps -- facturadaGuardada depende de fcGuardado
  }, [filas, cliente, area, marca, periodo, mostrar, texto, fcGuardado, orden, guardadas]);

  // Primer clic: importe y período de mayor a menor, textos de A a Z. Segundo clic: al revés.
  function ordenarPor(col: Columna, numero?: boolean) {
    const deMayorAMenor = numero || col === "periodo";
    setOrden((prev) => (prev?.col === col ? { col, asc: !prev.asc } : { col, asc: !deMayorAMenor }));
  }

  // Suma de las partes por presupuesto (todas, no solo las visibles).
  const sumaPorPpto = useMemo(() => {
    const m = new Map<string, number>();
    for (const f of filas) m.set(f.presupuestoId, (m.get(f.presupuestoId) ?? 0) + f.importe);
    return m;
  }, [filas]);
  const partesPorPpto = useMemo(() => {
    const m = new Map<string, number>();
    for (const f of filas) m.set(f.presupuestoId, (m.get(f.presupuestoId) ?? 0) + 1);
    return m;
  }, [filas]);

  const set = (id: string, cambios: Partial<FilaFactura>) => {
    setFilas((prev) => prev.map((f) => (f.id === id ? { ...f, ...cambios } : f)));
    setSinGuardar((prev) => ({ ...prev, [id]: { ...prev[id], ...cambios } }));
  };

  function guardar(id: string, cambios: Partial<FilaFactura> = {}) {
    const actual = filas.find((f) => f.id === id);
    if (!actual) return;
    const fila = { ...actual, ...cambios };
    setFilas((prev) => prev.map((f) => (f.id === id ? fila : f)));
    // Lo de esta fila se manda a guardar: deja de estar "sin guardar" (si se sigue escribiendo, vuelve a marcarse).
    const pendientesDeLaFila = { ...sinGuardar[id], ...cambios };
    setSinGuardar((prev) => {
      const resto = { ...prev };
      delete resto[id];
      return resto;
    });
    startTransition(async () => {
      const r = await guardarFacturaPresupuesto(id, aInput(fila));
      // Si no se pudo guardar, lo escrito no se pierde.
      if (!r?.ok) setSinGuardar((prev) => ({ ...prev, [id]: { ...pendientesDeLaFila, ...prev[id] } }));
      if (r?.ok) setFcGuardado((g) => ({ ...g, [id]: fila.fc }));
      setAviso(r?.ok ? { ok: true, texto: `${fila.codigo}: guardado` } : { ok: false, texto: `${fila.codigo}: ${r?.mensaje ?? "no se pudo guardar"}` });
      if (r?.ok) router.refresh();
    });
  }

  /**
   * Importe de una parte: si el presupuesto está en 2 partes y la otra todavía no se facturó, la otra se ajusta
   * sola para que entre las dos den la venta del presupuesto.
   */
  function guardarImporte(f: FilaFactura) {
    guardar(f.id);
    const otras = filas.filter((x) => x.presupuestoId === f.presupuestoId && x.id !== f.id);
    if (otras.length === 1 && !facturada(otras[0])) {
      const resto = Math.max(0, Math.round((f.ventaPresupuesto - f.importe) * 100) / 100);
      if (resto !== otras[0].importe) guardar(otras[0].id, { importe: resto });
    }
  }

  function accion(fn: () => Promise<{ ok: boolean; mensaje: string } | null>) {
    startTransition(async () => {
      const r = await fn();
      setAviso(r ? { ok: r.ok, texto: r.mensaje } : null);
      if (r?.ok) router.refresh();
    });
  }

  // Texto para pedir la OC: lo pendiente de facturar del cliente filtrado (sin costos ni márgenes).
  const pendientes = filas
    .filter((f) => !facturada(f) && (!cliente || f.cliente === cliente))
    .sort((a, b) => alfabetico(a.codigo ?? "", b.codigo ?? "") || a.orden - b.orden);
  // Solo el nombre del presupuesto y el monto neto.
  const textoOC = [
    "Buen día!",
    "",
    "Tenemos estos trabajos pendientes de facturación:",
    "",
    ...pendientes.map((f) => {
      const partes = partesPorPpto.get(f.presupuestoId) ?? 1;
      return `• ${f.titulo}${partes > 1 ? ` (parte ${f.orden + 1})` : ""}${f.sumados?.length ? ` (con ${f.sumados.map((x) => x.titulo).join(", ")})` : ""}: ${pesos(importeConSumados(f))} neto`;
    }),
    "",
    "¿Podrían enviarnos las OC así facturamos, por favor?",
    "Quedo atenta!",
    "",
    "Gracias",
    "Saludos!",
  ].join("\n");

  async function copiar() {
    try {
      await navigator.clipboard.writeText(textoOC);
      setCopiado("Copiado");
      // Ofrece registrar el pedido de OC en todos los que van en el texto (los que todavía no tienen OC).
      const sinOC = pendientes.filter((f) => !f.oc.trim());
      if (sinOC.length && window.confirm(`¿Registrar que hoy pediste la OC de ${sinOC.length === 1 ? "este presupuesto" : `estos ${sinOC.length} presupuestos`}?`)) {
        accion(() => registrarPedidoOC(sinOC.map((f) => f.id)));
      }
    } catch {
      setCopiado("No se pudo copiar: seleccioná el texto y copialo con Ctrl+C");
    }
  }

  const total = visibles.reduce((s, f) => s + importeConSumados(f), 0);

  return (
    <div className="space-y-3">
      <VolverAlPanel />
      <div className="card flex flex-wrap items-end gap-3">
        <label className="text-xs text-zinc-500">
          Buscar
          <input className="input mt-1 block w-56" placeholder="ID, cliente, proyecto, OC o FC" value={texto} onChange={(e) => setTexto(e.target.value)} />
        </label>
        <label className="text-xs text-zinc-500">
          Cliente
          <div className="mt-1 w-48 text-sm text-zinc-900">
            <SelectorBuscable etiqueta="Cliente" valor={cliente} opciones={[{ valor: "", texto: "Todos" }, ...clientes.map((c) => ({ valor: c, texto: c }))]} onCambio={(v) => { setCliente(v ?? ""); setMarca(""); }} />
          </div>
        </label>
        <label className="text-xs text-zinc-500">
          Marca
          <div className="mt-1 w-44 text-sm text-zinc-900">
            <SelectorBuscable etiqueta="Marca" valor={marca} opciones={[{ valor: "", texto: "Todas" }, ...marcas.map((m) => ({ valor: m, texto: m }))]} onCambio={(v) => setMarca(v ?? "")} />
          </div>
        </label>
        <label className="text-xs text-zinc-500">
          Área
          <div className="mt-1 w-44 text-sm text-zinc-900">
            <SelectorBuscable etiqueta="Área" valor={area} opciones={[{ valor: "", texto: "Todas" }, ...areas.map((a) => ({ valor: a, texto: a }))]} onCambio={(v) => setArea(v ?? "")} />
          </div>
        </label>
        <label className="text-xs text-zinc-500">
          Mostrar
          <select className="input mt-1 block w-48" value={mostrar} onChange={(e) => setMostrar(e.target.value as typeof mostrar)}>
            <option value="todo">Todo</option>
            <option value="pendiente">Pendiente de facturar</option>
            <option value="facturado">Facturado</option>
            <option value="sin-cobrar">Facturado sin cobrar</option>
          </select>
        </label>
        <label className="text-xs text-zinc-500">
          Período
          <div className="mt-1 w-32 text-sm text-zinc-900">
            <SelectorBuscable etiqueta="Período" ordenar={false} valor={periodo} opciones={[{ valor: "", texto: "Todos" }, ...periodos.map((m) => ({ valor: m, texto: nombreMes(m) }))]} onCambio={(v) => setPeriodo(v ?? "")} />
          </div>
        </label>
        <span className="flex-1" />
        <button type="button" className="btn-sec" onClick={() => setVerDetalle((v) => !v)} aria-expanded={verDetalle}>
          {verDetalle ? "Ocultar detalle para la OC" : "Detalle pendiente para pedir la OC"}
        </button>
      </div>

      {verDetalle && (
        <section className="card space-y-2">
          <h2 className="text-sm font-medium">Pendiente de facturar{cliente ? ` · ${cliente}` : " · todos los clientes"}</h2>
          {!cliente && <p className="text-xs text-amber-700">Elegí un cliente arriba para armar el detalle de ese cliente.</p>}
          <textarea
            readOnly
            rows={textoOC.split("\n").length}
            className="input max-w-xl resize-none font-normal leading-relaxed"
            value={textoOC} aria-label="Detalle para pedir la OC" onFocus={(e) => e.target.select()} />
          <div className="flex items-center gap-3">
            <button type="button" className="btn" onClick={copiar}>Copiar</button>
            {copiado && <span className="text-sm text-zinc-500">{copiado}</span>}
          </div>
        </section>
      )}

      {aviso && (
        <p className={`rounded-md px-3 py-2 text-sm ${aviso.ok ? "bg-green-50 text-green-800" : "bg-red-50 text-red-800"}`} role="status">{aviso.texto}</p>
      )}

      <div className="flex flex-wrap items-center justify-between gap-2">
        <p className="text-sm text-zinc-500">
          {visibles.length} {visibles.length === 1 ? "fila" : "filas"} · Clic en el título de una columna para ordenar.
          {orden && (
            <button type="button" className="ml-2 underline" onClick={() => setOrden(null)}>Volver al orden por ID</button>
          )}
        </p>
        <button
          type="button"
          className="btn-sec"
          disabled={!visibles.length}
          title="Baja a Excel las filas que se ven, con los filtros y el orden elegidos"
          onClick={() => {
            const columnas: ColumnaExcel<FilaFactura>[] = [
              { titulo: "Período", valor: (f) => (f.periodo ? nombreMes(f.periodo) : null), ancho: 10 },
              { titulo: "Área", valor: (f) => f.area, ancho: 18 },
              { titulo: "Cliente", valor: (f) => f.cliente, ancho: 22 },
              { titulo: "Marca", valor: (f) => f.marca, ancho: 18 },
              { titulo: "Proyecto", valor: (f) => f.titulo, ancho: 34 },
              { titulo: "ID", valor: (f) => f.codigo, ancho: 16 },
              { titulo: "Parte", valor: (f) => ((partesPorPpto.get(f.presupuestoId) ?? 1) > 1 ? `${f.orden + 1} de ${partesPorPpto.get(f.presupuestoId)}` : null), ancho: 8 },
              { titulo: "Importe neto", valor: (f) => importeConSumados(f), tipo: "pesos", ancho: 16 },
              { titulo: "Agregados", valor: (f) => (f.sumados?.length ? f.sumados.map((x) => `${x.codigo ?? ""} ${x.titulo}: ${pesos(x.importe)}`).join(" · ") : null), ancho: 30 },
              { titulo: "OC N°", valor: (f) => f.oc, ancho: 14 },
              { titulo: "FC N°", valor: (f) => f.fc, ancho: 16 },
              { titulo: "Estado", valor: (f) => (facturada(f) ? "Facturado" : "Pendiente de facturar"), ancho: 20 },
              { titulo: "FC enviada", valor: (f) => (f.fcEnviada ? "Sí" : "No"), ancho: 11 },
              { titulo: "Pago", valor: (f) => (f.pagada ? "Pagada" : "Pendiente"), ancho: 11 },
              { titulo: "Comentarios", valor: (f) => f.comentarios, ancho: 30 },
              { titulo: "Venta del presupuesto", valor: (f) => f.ventaPresupuesto, tipo: "pesos", ancho: 18 },
            ];
            descargarXlsx(`facturacion-${hoy()}`, "Facturación", columnas, visibles);
          }}
        >
          Descargar Excel
        </button>
      </div>

      <div className="card overflow-x-auto p-0">
        <table className="w-full min-w-[1000px]">
          <thead>
            <tr>
              {COLUMNAS.filter(({ col }) => !JUNTO_A[col]).map(({ col, clase }) => {
                const juntas = [col, ...(Object.keys(JUNTO_A) as Columna[]).filter((c) => JUNTO_A[c] === col)];
                return (
                  <th key={col} className={`th text-center ${clase ?? ""}`} aria-sort={juntas.includes(orden?.col as Columna) ? (orden!.asc ? "ascending" : "descending") : undefined}>
                    <span className="inline-flex flex-col items-center gap-0.5">
                      {juntas.map((c) => {
                        const { titulo, numero } = COLUMNAS.find((x) => x.col === c)!;
                        return (
                          <button key={c} type="button" className="inline-flex items-center justify-center gap-1 text-center uppercase hover:text-zinc-900" onClick={() => ordenarPor(c, numero)}>
                            {titulo}
                            <span className={orden?.col === c ? "text-zinc-900" : "text-zinc-300"}>{orden?.col === c ? (orden.asc ? "▲" : "▼") : "↕"}</span>
                          </button>
                        );
                      })}
                    </span>
                  </th>
                );
              })}
              <th className="th text-center">Comentarios</th>
            </tr>
          </thead>
          <tbody>
            {visibles.map((f) => {
              const partes = partesPorPpto.get(f.presupuestoId) ?? 1;
              const suma = sumaPorPpto.get(f.presupuestoId) ?? 0;
              const descuadre = Math.round((suma - f.ventaPresupuesto) * 100) / 100;
              return (
                <tr key={f.id} className={`align-top ${f.id === filaUrl ? "bg-amber-50" : ""}`}>
                  <td className="td">
                    {congelada(f) ? (
                      <span className={BLOQUEADO}>{f.periodo ? nombreMes(f.periodo) : "—"}</span>
                    ) : (
                      <div className="w-28">
                        <SelectorBuscable
                          etiqueta="Período de facturación"
                          ordenar={false}
                          className="px-1.5 text-xs"
                          placeholder="—"
                          valor={f.periodo || null}
                          opciones={[{ valor: "", texto: "—" }, ...mesesDe(meses, f).map((m) => ({ valor: m.valor, texto: m.nombre }))]}
                          onCambio={(v) => guardar(f.id, { periodo: v ?? "" })}
                        />
                      </div>
                    )}
                  </td>
                  <td className="td bg-zinc-50">
                    {f.cliente ?? "—"}
                    {f.marca && <span className="block text-xs text-zinc-500">{f.marca}</span>}
                    {f.area && <span className="mt-1 block"><EtiquetaArea nombre={f.area} color={f.areaColor} /></span>}
                  </td>
                  <td className="td bg-zinc-50">
                    {partes > 1 && <span className="text-zinc-400">↳ </span>}
                    <span className="font-medium">{f.titulo}</span>{" "}
                    <Link className="whitespace-nowrap font-mono text-xs text-zinc-500 underline" href={`/presupuestos/${f.presupuestoId}`}>{f.codigo}</Link>
                    {partes > 1 && <span className="ml-1 text-xs text-zinc-500">· parte {f.orden + 1} de {partes}</span>}
                    {descuadre !== 0 && (
                      <span className="mt-1 block text-xs text-amber-700">
                        Las partes suman {pesos(suma)} y el presupuesto vende {pesos(f.ventaPresupuesto)} ({descuadre > 0 ? "sobran" : "faltan"} {pesos(Math.abs(descuadre))}).
                      </span>
                    )}
                  </td>
                  <td className="td bg-zinc-50">
                    {partes > 1 && !congelada(f) ? (
                      <CampoPesos valor={f.importe} etiqueta="Importe neto" className="input min-w-32" onCambio={(v) => set(f.id, { importe: v ?? 0 })} onSalir={() => guardarImporte(f)} />
                    ) : (
                      // Con agregados: solo el total; el detalle, al pasar el mouse.
                      <span className="block whitespace-nowrap text-right tabular-nums" title={detalleSumados(f) ?? undefined}>{pesos(importeConSumados(f))}</span>
                    )}
                    {partes > 1 && !congelada(f) && <span className="mt-1 block text-[11px] text-zinc-500">Escribí el importe de esta parte</span>}
                    {partes > 1 && !!f.sumados?.length && (
                      <span className="mt-1 block text-[11px] text-zinc-500" title={detalleSumados(f) ?? undefined}>Con agregados: {pesos(importeConSumados(f))}</span>
                    )}
                  </td>
                  <td className="td">
                    {congelada(f) ? (
                      <span className={BLOQUEADO}>{f.oc || "—"}</span>
                    ) : (
                      <input className="input min-w-24" aria-label="OC N°" value={f.oc} placeholder="—" onChange={(e) => set(f.id, { oc: e.target.value })} onBlur={() => guardar(f.id)} />
                    )}
                    {/* Sin OC: cuántas veces se le pidió al cliente (y botón para registrar el pedido de hoy). */}
                    {!f.oc.trim() && !facturada(f) && (
                      <span className="mt-1 block text-[11px] leading-tight">
                        {(f.ocPedidos ?? []).length > 0 && (
                          <span className="mr-1 inline-block rounded-full bg-amber-100 px-2 py-0.5 font-semibold text-amber-900">
                            OC pedida {f.ocPedidos!.length} {f.ocPedidos!.length === 1 ? "vez" : "veces"}
                          </span>
                        )}
                        <button
                          type="button"
                          className="text-zinc-600 underline hover:text-zinc-900"
                          onClick={() => accion(() => registrarPedidoOC([f.id]))}
                          title="Registrar que hoy le pediste la OC al cliente"
                        >
                          + La pedí hoy
                        </button>
                        {(f.ocPedidos ?? []).length > 0 && (
                          <span className="mt-0.5 block text-zinc-500">{f.ocPedidos!.map((d) => `${d.slice(8, 10)}/${d.slice(5, 7)}`).join(" · ")}</span>
                        )}
                      </span>
                    )}
                  </td>
                  <td className="td">
                    {congelada(f) ? (
                      <span className={BLOQUEADO}>{f.fc}</span>
                    ) : (
                      <input className="input min-w-28" aria-label="FC N°" value={f.fc} placeholder="—" onChange={(e) => set(f.id, { fc: e.target.value })} onBlur={() => guardar(f.id)} />
                    )}
                    {!facturada(f) && <SugerenciaFc filaId={f.id} importe={f.importe} sigma={sigma} abrirAlCargar={f.id === filaUrl} />}
                    <span className={`mt-1 inline-block whitespace-nowrap rounded-full border px-2 py-0.5 text-[11px] font-semibold ${facturada(f) ? VERDE : AMBAR}`}>
                      {facturada(f) ? "Facturado" : "Pendiente de facturar"}
                    </span>
                  </td>
                  <td className="td">
                    <span className="block text-[10px] uppercase tracking-wide text-zinc-500">Enviada</span>
                    <select className={`${SI_NO} ${f.fcEnviada ? VERDE : AMBAR}`} aria-label="FC enviada" value={f.fcEnviada ? "si" : "no"} onChange={(e) => guardar(f.id, { fcEnviada: e.target.value === "si" })}>
                      <option value="no" className="bg-white text-zinc-900">No</option>
                      <option value="si" className="bg-white text-zinc-900">Sí</option>
                    </select>
                    <span className="mt-1.5 block text-[10px] uppercase tracking-wide text-zinc-500">Pago</span>
                    <select className={`${SI_NO} ${f.pagada ? VERDE : AMBAR}`} aria-label="Estado de pago" value={f.pagada ? "pagada" : "pendiente"} onChange={(e) => guardar(f.id, { pagada: e.target.value === "pagada" })}>
                      <option value="pendiente" className="bg-white text-zinc-900">Pendiente</option>
                      <option value="pagada" className="bg-white text-zinc-900">Pagada</option>
                    </select>
                  </td>
                  <td className="td text-xs">
                    <CampoComentario className="input min-w-28" valor={f.comentarios} onCambio={(v) => set(f.id, { comentarios: v })} onSalir={() => guardar(f.id)} />
                    {/* Acciones de la fila debajo del comentario: así la tabla entra en pantallas de 1280 px. */}
                    <span className="mt-1.5 block whitespace-nowrap">
                    {congelada(f) && (
                      <>
                        <span className="block font-medium text-zinc-600">🔒 Facturada</span>
                        <button type="button" className="text-zinc-500 underline hover:text-zinc-900" onClick={() => setADestrabar(f)}>Modificar</button>
                      </>
                    )}
                    {facturadaGuardada(f) && !congelada(f) && (
                      <>
                        <span className="block font-medium text-amber-700">🔓 Modificando</span>
                        <button type="button" className="text-zinc-600 underline hover:text-zinc-900" title="Volver a congelar la fila" onClick={() => trabar(f.id, true)}>Listo</button>
                      </>
                    )}
                    {!facturada(f) && (
                      <button type="button" className="text-zinc-600 underline" title="El cliente manda la OC en partes" onClick={() => accion(() => dividirFacturaPresupuesto(f.id))}>
                        Dividir
                      </button>
                    )}
                    {partes > 1 && !facturada(f) && (
                      <button type="button" className="ml-2 text-zinc-400 hover:text-red-600" title="Quitar esta parte (su importe pasa a otra parte)" onClick={() => accion(() => quitarParteFacturaPresupuesto(f.id))}>
                        ✕
                      </button>
                    )}
                    </span>
                  </td>
                </tr>
              );
            })}
            {!visibles.length && (
              <tr><td colSpan={8} className="td py-6 text-center text-sm text-zinc-500">No hay filas con esos filtros.</td></tr>
            )}
          </tbody>
          {visibles.length > 0 && (
            <tfoot>
              <tr className="border-t border-zinc-200 font-semibold">
                <td className="td" colSpan={3}>Total de lo que se ve</td>
                <td className="td whitespace-nowrap text-right tabular-nums">{pesos(total)}</td>
                <td className="td" colSpan={4} />
              </tr>
            </tfoot>
          )}
        </table>
      </div>
      {aDestrabar && (
        <AvisoFacturada
          fila={aDestrabar}
          onCancelar={() => setADestrabar(null)}
          onConfirmar={() => {
            trabar(aDestrabar.id, false);
            setADestrabar(null);
          }}
        />
      )}
    </div>
  );
}

/** Antes de cambiar una fila ya facturada: el cambio puede no coincidir con la factura emitida. */
function AvisoFacturada({ fila, onCancelar, onConfirmar }: { fila: FilaFactura; onCancelar: () => void; onConfirmar: () => void }) {
  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/30 p-4" role="dialog" aria-modal="true" aria-labelledby="aviso-facturada" onClick={onCancelar}>
      <div className="card w-full max-w-md border-amber-300 shadow-xl" onClick={(e) => e.stopPropagation()}>
        <p id="aviso-facturada" className="text-lg font-semibold">⚠️ Esta fila ya está facturada</p>
        <p className="mt-2 text-sm text-zinc-700">
          Tiene la factura <b>{fila.fc}</b> por <b>{pesos(importeConSumados(fila))}</b>. Si cambiás el importe, la OC o el período, ya no va a coincidir con la factura emitida.
        </p>
        <p className="mt-2 text-sm text-zinc-700">¿Querés modificarla igual?</p>
        <div className="mt-4 flex justify-end gap-2">
          <button type="button" className="btn-sec" onClick={onCancelar} autoFocus>Cancelar</button>
          <button type="button" className="btn bg-amber-700 hover:bg-amber-800" onClick={onConfirmar}>Sí, modificar</button>
        </div>
      </div>
    </div>
  );
}

/** Meses para elegir: no antes del mes en que se hizo el presupuesto (se mantiene el ya cargado, si es otro). */
function mesesDe(meses: { valor: string; nombre: string }[], f: FilaFactura) {
  const lista = meses.filter((m) => !f.mesMinimo || m.valor >= f.mesMinimo);
  return !f.periodo || lista.some((m) => m.valor === f.periodo) ? lista : [{ valor: f.periodo, nombre: nombreMes(f.periodo) }, ...lista];
}

/** "Original $X + Escenario extra $Y", para el cartelito al pasar el mouse por el importe. */
function detalleSumados(f: FilaFactura) {
  if (!f.sumados?.length) return null;
  return [`Original ${pesos(f.importe)}`, ...f.sumados.map((x) => `+ ${x.titulo} (${x.codigo ?? "agregado"}) ${pesos(x.importe)}`)].join("\n");
}
