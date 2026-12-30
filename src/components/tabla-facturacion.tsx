"use client";

import { MenuMas } from "@/components/menu-mas";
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

const SI_NO = "cursor-pointer rounded-full border px-2.5 py-1 text-xs font-semibold";
const VERDE = "bg-green-100 text-green-800 border-green-300";
const AMBAR = "bg-amber-50 text-amber-800 border-amber-200";

type Mostrar = "todo" | "pendiente" | "facturado" | "sin-cobrar" | "cobrado";

const PESTANAS: { id: Mostrar; titulo: string }[] = [
  { id: "pendiente", titulo: "Por facturar" },
  { id: "sin-cobrar", titulo: "Facturadas sin cobrar" },
  { id: "cobrado", titulo: "Cobradas" },
  { id: "todo", titulo: "Todas" },
];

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
    mostrar: (["pendiente", "facturado", "sin-cobrar", "cobrado", "todo"].includes(params.get("mostrar") ?? "") ? params.get("mostrar") : "pendiente") as Mostrar,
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

  const pasaFiltros = (f: FilaFactura, t: string) =>
    (!cliente || f.cliente === cliente) &&
    (!area || f.area === area) &&
    (!marca || f.marca === marca) &&
    (!periodo || f.periodo === periodo) &&
    (!t || `${f.codigo} ${detalle(f)} ${f.oc} ${f.fc}`.toLowerCase().includes(t));
  const enPestana = (f: FilaFactura, m: Mostrar) =>
    m === "todo" ||
    (m === "pendiente" && !facturadaGuardada(f)) ||
    (m === "facturado" && facturadaGuardada(f)) ||
    (m === "sin-cobrar" && facturadaGuardada(f) && !f.pagada) ||
    (m === "cobrado" && facturadaGuardada(f) && f.pagada);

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
      .filter((f) => pasaFiltros(f, t) && enPestana(f, mostrar))
      .sort((a, b) => porColumna(a, b) || porCodigo(a, b));
    // eslint-disable-next-line react-hooks/exhaustive-deps -- pasaFiltros y enPestana dependen de estos valores
  }, [filas, cliente, area, marca, periodo, mostrar, texto, fcGuardado, orden, guardadas]);
  // Cuántas filas hay en cada pestaña (con los demás filtros).
  const cuenta = (m: Mostrar) => filas.filter((f) => pasaFiltros(f, texto.trim().toLowerCase()) && enPestana(f, m)).length;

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

  const porFacturar = mostrar === "pendiente";
  const titulos: { col: Columna | null; titulo: string; numero?: boolean; clase?: string }[] = [
    { col: "detalle", titulo: "Proyecto" },
    { col: "cliente", titulo: "Cliente" },
    { col: "importe", titulo: "Neto", numero: true, clase: "text-right" },
    { col: "periodo", titulo: "Período" },
    { col: "oc", titulo: "OC" },
    { col: "fc", titulo: "Factura" },
    porFacturar ? { col: null, titulo: "Avance" } : { col: "pagada" as Columna, titulo: "Enviada · Cobro" },
    { col: null, titulo: "" },
  ];
  const filtroChico = "mt-0 w-40 text-sm text-zinc-900";

  return (
    <div className="space-y-3">
      <VolverAlPanel />
      <nav className="flex gap-1 overflow-x-auto border-b border-zinc-200" aria-label="Qué facturas ver">
        {PESTANAS.map((x) => (
          <button
            key={x.id}
            type="button"
            onClick={() => setMostrar(x.id)}
            aria-current={mostrar === x.id ? "page" : undefined}
            className={`-mb-px flex items-center gap-1.5 whitespace-nowrap border-b-2 px-3.5 py-2 text-sm font-medium ${mostrar === x.id ? "border-quo-500 text-quo-600" : "border-transparent text-zinc-500 hover:text-zinc-900"}`}
          >
            {x.titulo}
            <span className={`rounded-full px-1.5 text-[11px] ${mostrar === x.id ? "bg-quo-50 text-quo-600" : "bg-zinc-100 text-zinc-500"}`}>{cuenta(x.id)}</span>
          </button>
        ))}
      </nav>

      <div className="flex flex-wrap items-center gap-2">
        <input className="input w-64" placeholder="🔍 Buscar ID, proyecto, OC o FC" aria-label="Buscar" value={texto} onChange={(e) => setTexto(e.target.value)} />
        <div className={filtroChico}>
          <SelectorBuscable etiqueta="Cliente" placeholder="Cliente: todos" valor={cliente || null} opciones={[{ valor: "", texto: "Cliente: todos" }, ...clientes.map((c) => ({ valor: c, texto: c }))]} onCambio={(v) => { setCliente(v ?? ""); setMarca(""); }} />
        </div>
        {cliente && marcas.length > 1 && (
          <div className={filtroChico}>
            <SelectorBuscable etiqueta="Marca" placeholder="Marca: todas" valor={marca || null} opciones={[{ valor: "", texto: "Marca: todas" }, ...marcas.map((m) => ({ valor: m, texto: m }))]} onCambio={(v) => setMarca(v ?? "")} />
          </div>
        )}
        <div className={filtroChico}>
          <SelectorBuscable etiqueta="Área" placeholder="Área: todas" valor={area || null} opciones={[{ valor: "", texto: "Área: todas" }, ...areas.map((a) => ({ valor: a, texto: a }))]} onCambio={(v) => setArea(v ?? "")} />
        </div>
        <div className="w-36 text-sm text-zinc-900">
          <SelectorBuscable etiqueta="Período" placeholder="Período: todos" ordenar={false} valor={periodo || null} opciones={[{ valor: "", texto: "Período: todos" }, ...periodos.map((m) => ({ valor: m, texto: nombreMes(m) }))]} onCambio={(v) => setPeriodo(v ?? "")} />
        </div>
        {orden && (
          <button type="button" className="text-xs text-zinc-500 underline" onClick={() => setOrden(null)}>Volver al orden por ID</button>
        )}
        <span className="flex-1" />
        <button type="button" className="btn-sec" onClick={() => setVerDetalle((v) => !v)} aria-expanded={verDetalle}>
          {verDetalle ? "Ocultar detalle" : "Detalle para pedir OC"}
        </button>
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
          ⬇ Excel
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
        <p className={`rounded-lg px-3 py-2 text-sm ${aviso.ok ? "bg-green-50 text-green-800" : "bg-red-50 text-red-800"}`} role="status">{aviso.texto}</p>
      )}

      <div className="card p-0">
        <table className="w-full text-sm">
          <thead className="bg-zinc-50">
            <tr>
              {titulos.map(({ col, titulo, numero, clase }, k) => (
                <th key={k} className={`th py-1.5 text-[11px] ${clase ?? ""}`} aria-sort={col && orden?.col === col ? (orden.asc ? "ascending" : "descending") : undefined}>
                  {col ? (
                    <button type="button" className="inline-flex items-center gap-1 uppercase hover:text-zinc-900" onClick={() => ordenarPor(col, numero)} title="Ordenar">
                      {titulo}
                      {orden?.col === col && <span className="text-zinc-900">{orden.asc ? "▲" : "▼"}</span>}
                    </button>
                  ) : (
                    titulo
                  )}
                </th>
              ))}
            </tr>
          </thead>
          <tbody>
            {visibles.map((f) => {
              const partes = partesPorPpto.get(f.presupuestoId) ?? 1;
              const suma = sumaPorPpto.get(f.presupuestoId) ?? 0;
              const descuadre = Math.round((suma - f.ventaPresupuesto) * 100) / 100;
              const pedidos = f.ocPedidos ?? [];
              const celda = "td py-1.5 whitespace-nowrap";
              return (
                <tr key={f.id} className={`hover:bg-zinc-50/70 ${f.id === filaUrl ? "bg-amber-50" : ""}`}>
                  <td className="td max-w-[14rem] py-1.5 min-[1500px]:max-w-[17rem] min-[1800px]:max-w-[24rem]">
                    <div className="flex items-baseline gap-1.5 overflow-hidden">
                      <span className="size-2 shrink-0 translate-y-[-1px] rounded-full" style={{ background: f.areaColor ?? "#a1a1aa" }} title={f.area ?? undefined} aria-label={f.area ?? undefined} />
                      <span className="truncate font-medium" title={`${f.titulo} · ${f.codigo ?? ""}`}>{f.titulo}</span>
                      {partes > 1 && <span className="shrink-0 text-xs text-zinc-500">parte {f.orden + 1}/{partes}</span>}
                      <Link className="hidden shrink-0 font-mono text-[11px] text-zinc-400 min-[1800px]:inline hover:text-zinc-900 hover:underline" href={`/presupuestos/${f.presupuestoId}`}>{f.codigo}</Link>
                    </div>
                    {descuadre !== 0 && (
                      <span className="block text-xs text-amber-700">
                        Las partes suman {pesos(suma)} y el presupuesto vende {pesos(f.ventaPresupuesto)} ({descuadre > 0 ? "sobran" : "faltan"} {pesos(Math.abs(descuadre))}).
                      </span>
                    )}
                  </td>
                  <td className="td max-w-[8rem] truncate py-1.5 min-[1400px]:max-w-[11rem] min-[1800px]:max-w-[18rem]" title={[f.cliente, f.marca].filter(Boolean).join(" · ")}>
                    {f.cliente ?? "—"}
                    {f.marca && <span className="text-xs text-zinc-500"> · {f.marca}</span>}
                  </td>
                  <td className={`${celda} text-right`}>
                    {partes > 1 && !congelada(f) ? (
                      <CampoPesos valor={f.importe} etiqueta="Importe neto de esta parte" className="input w-32 py-1 text-right" onCambio={(v) => set(f.id, { importe: v ?? 0 })} onSalir={() => guardarImporte(f)} />
                    ) : (
                      // Con agregados: solo el total; el detalle, al pasar el mouse.
                      <span className="font-semibold tabular-nums" title={detalleSumados(f) ?? undefined}>{pesos(importeConSumados(f))}</span>
                    )}
                  </td>
                  <td className={celda}>
                    {congelada(f) ? (
                      <span className="text-zinc-600">{f.periodo ? nombreMes(f.periodo) : "—"}</span>
                    ) : (
                      <div className="w-[5.5rem]">
                        <SelectorBuscable
                          etiqueta="Período de facturación"
                          ordenar={false}
                          className="px-1.5 py-1 text-xs"
                          placeholder="—"
                          valor={f.periodo || null}
                          opciones={[{ valor: "", texto: "—" }, ...mesesDe(meses, f).map((m) => ({ valor: m.valor, texto: m.nombre }))]}
                          onCambio={(v) => guardar(f.id, { periodo: v ?? "" })}
                        />
                      </div>
                    )}
                  </td>
                  <td className={celda}>
                    <span className="flex items-center gap-1.5">
                      {congelada(f) ? (
                        <span className="text-zinc-600">{f.oc || "—"}</span>
                      ) : (
                        <input className="input w-24 px-2 py-1 text-xs" aria-label="OC N°" value={f.oc} placeholder="+ cargar OC" onChange={(e) => set(f.id, { oc: e.target.value })} onBlur={() => guardar(f.id)} />
                      )}
                      {/* Sin OC: cuántas veces se le pidió al cliente. */}
                      {!f.oc.trim() && !facturada(f) && pedidos.length > 0 && (
                        <span
                          className={`rounded-full px-2 py-0.5 text-[11px] font-semibold ${pedidos.length > 1 ? "bg-amber-100 text-amber-900" : "bg-zinc-100 text-zinc-600"}`}
                          title={`Pedida: ${pedidos.map((d) => `${d.slice(8, 10)}/${d.slice(5, 7)}`).join(" · ")}`}
                        >
                          pedida {pedidos.length}×
                        </span>
                      )}
                    </span>
                  </td>
                  <td className={celda}>
                    {congelada(f) ? (
                      <span>{f.fc}</span>
                    ) : facturada(f) ? (
                      <input className="input w-36 px-2 py-1 text-xs" aria-label="FC N°" value={f.fc} onChange={(e) => set(f.id, { fc: e.target.value })} onBlur={() => guardar(f.id)} />
                    ) : (
                      <SugerenciaFc filaId={f.id} importe={f.importe} sigma={sigma} abrirAlCargar={f.id === filaUrl} />
                    )}
                  </td>
                  <td className={celda}>
                    {facturada(f) ? (
                      <span className="flex items-center gap-1">
                        <select className={`${SI_NO} appearance-none py-0.5 ${f.fcEnviada ? VERDE : AMBAR}`} aria-label="FC enviada" title="¿Se le mandó la factura al cliente?" value={f.fcEnviada ? "si" : "no"} onChange={(e) => guardar(f.id, { fcEnviada: e.target.value === "si" })}>
                          <option value="no" className="bg-white text-zinc-900">Sin enviar</option>
                          <option value="si" className="bg-white text-zinc-900">Enviada</option>
                        </select>
                        <select className={`${SI_NO} appearance-none py-0.5 ${f.pagada ? VERDE : AMBAR}`} aria-label="Estado de pago" value={f.pagada ? "pagada" : "pendiente"} onChange={(e) => guardar(f.id, { pagada: e.target.value === "pagada" })}>
                          <option value="pendiente" className="bg-white text-zinc-900">Sin cobrar</option>
                          <option value="pagada" className="bg-white text-zinc-900">Cobrada</option>
                        </select>
                      </span>
                    ) : (
                      <Avance f={f} />
                    )}
                  </td>
                  <td className={`${celda} text-right`}>
                    <span className="inline-flex items-center gap-0.5">
                      {f.comentarios.trim() && <span className="cursor-help text-sm" title={f.comentarios}>💬</span>}
                      {congelada(f) && <span className="text-xs text-zinc-400" title="Facturada: para cambiar algo, ⋯ → Modificar">🔒</span>}
                      <MenuMas ancho="w-64">
                        {!facturada(f) && (
                          <label className="px-1 text-[11px] text-zinc-500">
                            FC N° a mano (si no está en Sigma)
                            <input className="input mt-0.5 w-full px-2 py-1 text-xs" value={f.fc} placeholder="Ej. FA 5-1400" onChange={(e) => set(f.id, { fc: e.target.value })} onBlur={() => guardar(f.id)} />
                          </label>
                        )}
                        <label className="px-1 text-[11px] text-zinc-500">
                          Comentario
                          <CampoComentario className="input mt-0.5 w-full text-xs" valor={f.comentarios} onCambio={(v) => set(f.id, { comentarios: v })} onSalir={() => guardar(f.id)} />
                        </label>
                        {!f.oc.trim() && !facturada(f) && (
                          <button type="button" className="rounded px-2 py-1 text-left hover:bg-zinc-100" onClick={() => accion(() => registrarPedidoOC([f.id]))}>
                            📨 Hoy le pedí la OC al cliente
                          </button>
                        )}
                        {!facturada(f) && (
                          <button type="button" className="rounded px-2 py-1 text-left hover:bg-zinc-100" title="El cliente manda la OC en partes" onClick={() => accion(() => dividirFacturaPresupuesto(f.id))}>
                            ✂ Dividir en partes
                          </button>
                        )}
                        {partes > 1 && !facturada(f) && (
                          <button type="button" className="rounded px-2 py-1 text-left text-red-700 hover:bg-red-50" onClick={() => accion(() => quitarParteFacturaPresupuesto(f.id))}>
                            ✕ Quitar esta parte
                          </button>
                        )}
                        {congelada(f) && (
                          <button type="button" className="rounded px-2 py-1 text-left hover:bg-zinc-100" onClick={() => setADestrabar(f)}>🔓 Modificar (ya facturada)</button>
                        )}
                        {facturadaGuardada(f) && !congelada(f) && (
                          <button type="button" className="rounded px-2 py-1 text-left hover:bg-zinc-100" onClick={() => trabar(f.id, true)}>🔒 Listo, volver a trabar</button>
                        )}
                        <Link className="rounded px-2 py-1 hover:bg-zinc-100" href={`/presupuestos/${f.presupuestoId}`}>Abrir presupuesto</Link>
                      </MenuMas>
                    </span>
                  </td>
                </tr>
              );
            })}
            {!visibles.length && (
              <tr><td colSpan={titulos.length} className="td py-6 text-center text-sm text-zinc-500">No hay nada acá con esos filtros.</td></tr>
            )}
          </tbody>
          {visibles.length > 0 && (
            <tfoot>
              <tr className="border-t border-zinc-200 font-semibold">
                <td className="td text-zinc-500" colSpan={2}>{visibles.length} {visibles.length === 1 ? "fila" : "filas"}</td>
                <td className="td whitespace-nowrap text-right tabular-nums">{pesos(total)}</td>
                <td className="td" colSpan={titulos.length - 3} />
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

/** En qué paso está una fila sin facturar: pedir la OC → esperando la OC → facturar. */
function Avance({ f }: { f: FilaFactura }) {
  const conOc = !!f.oc.trim();
  const pedida = conOc || (f.ocPedidos ?? []).length > 0;
  const paso = conOc ? 2 : pedida ? 1 : 0;
  const texto = conOc ? "Facturar" : pedida ? "Esperando la OC" : "Pedir la OC";
  return (
    <span className="flex items-center gap-2" title={texto}>
      <span className="flex gap-0.5" aria-label={texto}>
        {[0, 1, 2].map((k) => (
          <span key={k} className={`h-1.5 w-4 rounded-full ${k < paso ? "bg-quo-500" : "bg-zinc-200"}`} />
        ))}
      </span>
      <span className="hidden text-xs text-zinc-500 min-[1400px]:inline">{texto}</span>
    </span>
  );
}
