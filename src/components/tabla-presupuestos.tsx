"use client";

import { Ayuda } from "@/components/ayuda";

import Link from "next/link";
import { useMemo, useState, useTransition } from "react";
import { useRouter, useSearchParams } from "next/navigation";
import { VolverAlPanel } from "@/components/volver-al-panel";
import { SelectorBuscable } from "@/components/selector-buscable";
import { fechaHora, useBorradoresSinGuardar } from "@/components/borradores-sin-guardar";
import { descargarXlsx, type ColumnaExcel } from "@/lib/excel";
import { aprobarPresupuesto, cambiarEstado, desaprobarPresupuesto } from "@/app/actions";
import {
  COLOR_EJECUCION,
  COLOR_ESTADO,
  ESTADOS_COMERCIALES,
  ETAPAS_EJECUCION,
  ETIQUETA_EJECUCION,
  ETIQUETA_ESTADO,
  estaCongelado,
  estadoComercial,
  opcionesComerciales,
  type Estado,
} from "@/lib/presupuesto-calc";
import { DIAS_SIN_RESPUESTA, diasEntre, fecha, hoy, pesos, PRIMER_DIA } from "@/lib/formato";
import { alfabetico } from "@/lib/opciones";

export type FilaPresupuesto = {
  id: string;
  codigo: string | null;
  titulo: string;
  cliente: string | null;
  marca: string | null;
  responsable: string | null;
  area: string | null;
  areaColor?: string | null;
  estado: Estado;
  version: number;
  fechaElaboracion: string | null;
  fechaEvento: string | null;
  /** Fecha en que pasó a Enviado. */
  fechaEnvio: string | null;
  /** Ya no se le imputan costos (Compras, Personal). */
  costosCerrados?: boolean;
  /** Trade: fecha de certificación (se muestra en la columna Evento). */
  fechaCertificacion: string | null;
  costo: number;
  /** Contribución / venta en % (igual que el Resumen del presupuesto). */
  margenPct: number | null;
  venta: number;
  costoReal: number | null;
  /** Según Facturación: null si no está aprobado. */
  facturacion: "pendiente" | "parcial" | "facturado" | null;
  /** Agregado (pedido extra del cliente): id del presupuesto original. */
  agregadoDe?: string | null;
};

/** Cada agregado va justo debajo de su presupuesto original (si el original está en la lista). */
function conAgregadosDebajo(lista: FilaPresupuesto[]) {
  const ids = new Set(lista.map((x) => x.id));
  const debajo = (x: FilaPresupuesto) => !!x.agregadoDe && ids.has(x.agregadoDe);
  const porOriginal = new Map<string, FilaPresupuesto[]>();
  for (const x of lista.filter(debajo)) porOriginal.set(x.agregadoDe!, [...(porOriginal.get(x.agregadoDe!) ?? []), x]);
  return lista.filter((x) => !debajo(x)).flatMap((x) => [x, ...(porOriginal.get(x.id) ?? []).sort((a, b) => alfabetico(a.codigo ?? "", b.codigo ?? ""))]);
}


type Columna =
  | "codigo" | "cliente" | "titulo" | "responsable" | "area" | "fechaElaboracion" | "fechaEvento"
  | "estado" | "ejecucion" | "costo" | "venta" | "costoReal" | "margen";

const FACTURACION_TEXTO = { pendiente: "Pendiente", parcial: "Facturado en parte", facturado: "Facturado" } as const;
/** Columnas del Excel: lo mismo que la tabla, con cliente y marca separados y las fechas de envío y certificación. */
const COLUMNAS_EXCEL: ColumnaExcel<FilaPresupuesto>[] = [
  { titulo: "ID", valor: (f) => f.codigo, ancho: 16 },
  { titulo: "Cliente", valor: (f) => f.cliente, ancho: 22 },
  { titulo: "Marca", valor: (f) => f.marca, ancho: 18 },
  { titulo: "Proyecto", valor: (f) => f.titulo, ancho: 34 },
  { titulo: "Responsable", valor: (f) => f.responsable, ancho: 16 },
  { titulo: "Área", valor: (f) => f.area, ancho: 18 },
  { titulo: "Elaboración", valor: (f) => f.fechaElaboracion, tipo: "fecha", ancho: 12 },
  { titulo: "Evento", valor: (f) => f.fechaEvento, tipo: "fecha", ancho: 12 },
  { titulo: "Certificación", valor: (f) => f.fechaCertificacion, tipo: "fecha", ancho: 13 },
  { titulo: "Enviado", valor: (f) => f.fechaEnvio, tipo: "fecha", ancho: 12 },
  { titulo: "Estado", valor: (f) => ETIQUETA_ESTADO[estadoComercial(f.estado)], ancho: 12 },
  { titulo: "Ejecución", valor: (f) => (estaCongelado(f.estado) ? ETIQUETA_EJECUCION[f.estado as (typeof ETAPAS_EJECUCION)[number]] : null), ancho: 14 },
  { titulo: "Versión", valor: (f) => f.version, tipo: "numero", ancho: 8 },
  { titulo: "Costo", valor: (f) => f.costo, tipo: "pesos", ancho: 16 },
  { titulo: "Venta", valor: (f) => f.venta, tipo: "pesos", ancho: 16 },
  { titulo: "Costo real", valor: (f) => f.costoReal, tipo: "pesos", ancho: 16 },
  { titulo: "Facturación", valor: (f) => (f.facturacion ? FACTURACION_TEXTO[f.facturacion] : null), ancho: 18 },
];

/** Valor con el que se ordena cada columna (null = sin dato, va siempre al final). */
function valorOrden(f: FilaPresupuesto, col: Columna): string | number | null {
  switch (col) {
    case "fechaEvento": return f.fechaEvento ?? f.fechaCertificacion;
    case "estado": return ESTADOS_COMERCIALES.indexOf(estadoComercial(f.estado));
    case "margen": return margenDe(f);
    case "ejecucion": return estaCongelado(f.estado) ? ETAPAS_EJECUCION.indexOf(f.estado as (typeof ETAPAS_EJECUCION)[number]) : null;
    default: return f[col];
  }
}

/** Margen presupuestado: contribución (venta − costo − impuestos) / venta, en %. */
const margenDe = (f: FilaPresupuesto) => f.margenPct;

/** Pestañas de arriba: agrupan por estado. */
const PESTANAS = [
  { id: "activos", titulo: "En curso", ayuda: "Todo lo que no está facturado, rechazado ni cancelado" },
  { id: "borrador", titulo: "Borradores" },
  { id: "enviado", titulo: "Enviados" },
  { id: "aprobados", titulo: "Aprobados" },
  { id: "facturado", titulo: "Facturados" },
  { id: "todos", titulo: "Todos" },
] as const;
type Pestana = (typeof PESTANAS)[number]["id"];
function enPestana(e: Estado, t: Pestana) {
  switch (t) {
    case "activos": return !["facturado", "rechazado", "cancelado"].includes(e);
    case "borrador": return e === "borrador";
    case "enviado": return e === "enviado";
    case "aprobados": return e === "aprobado" || e === "en_ejecucion" || e === "finalizado";
    case "facturado": return e === "facturado";
    default: return true;
  }
}
/** Iniciales del responsable: "BIANCA" → "BI", "Ana Paz" → "AP". */
const iniciales = (n: string) => {
  const p = n.trim().split(/\s+/);
  return (p.length > 1 ? p[0][0] + p[1][0] : n.trim().slice(0, 2)).toUpperCase();
};

const FILTROS_VACIOS = {
  texto: "",
  cliente: "",
  marca: "",
  area: "",
  estado: "",
  ejecucion: "",
  responsable: "",
  elaboracionDesde: "",
  elaboracionHasta: "",
  eventoDesde: "",
  eventoHasta: "",
};
type Filtros = typeof FILTROS_VACIOS;

const unicos = (valores: (string | null)[]) => [...new Set(valores.filter((v): v is string => !!v))].sort(alfabetico);
const normalizar = (s: string) => s.normalize("NFD").replace(/[̀-ͯ]/g, "").toLowerCase();
const enRango = (valor: string | null, desde: string, hasta: string) =>
  (!desde && !hasta) || (!!valor && (!desde || valor >= desde) && (!hasta || valor <= hasta));

export function TablaPresupuestos({
  filas,
  nombres = { clientes: {}, areas: {} },
}: {
  filas: FilaPresupuesto[];
  /** Nombres de clientes y áreas por id, para mostrar el presupuesto nuevo a medias (que solo tiene los ids). */
  nombres?: { clientes: Record<string, string>; areas: Record<string, string>; coloresArea?: Record<string, string | null> };
}) {
  const router = useRouter();
  // Los filtros pueden venir en la URL (desde el Panel): ?estado=enviado&area=BTL&cliente=CCU
  const params = useSearchParams();
  const desdeUrl = (): Filtros => ({
    ...FILTROS_VACIOS,
    ...Object.fromEntries((["estado", "area", "cliente", "marca", "responsable", "eventoDesde", "eventoHasta"] as const).map((k) => [k, params.get(k) ?? ""])),
  });
  const tabDeUrl = (): Pestana => {
    const e = params.get("estado");
    return e === "enviado" || e === "borrador" || e === "facturado" ? e : e === "aprobado" ? "aprobados" : e ? "todos" : "activos";
  };
  const [tab, setTab] = useState<Pestana>(tabDeUrl);
  const [f, setF] = useState<Filtros>(() => {
    const d = desdeUrl();
    // Los estados que tienen pestaña se ven con la pestaña, no como filtro.
    return ["enviado", "borrador", "facturado", "aprobado"].includes(d.estado) ? { ...d, estado: "" } : d;
  });
  // Si se vuelve a entrar con otros filtros en la URL (la pantalla queda en memoria), se aplican.
  const [url, setUrl] = useState(params.toString());
  if (url !== params.toString()) {
    setUrl(params.toString());
    const d = desdeUrl();
    setTab(tabDeUrl());
    setF(["enviado", "borrador", "facturado", "aprobado"].includes(d.estado) ? { ...d, estado: "" } : d);
  }
  // Estado cambiado desde la lista: se muestra al instante mientras se guarda.
  const [estados, setEstados] = useState<Record<string, Estado>>({});
  // Cuando llegan datos nuevos del servidor (ej. Facturación lo pasó a Facturado), manda lo guardado.
  const [filasRecibidas, setFilasRecibidas] = useState(filas);
  if (filasRecibidas !== filas) {
    setFilasRecibidas(filas);
    setEstados({});
  }
  const [aviso, setAviso] = useState<{ ok: boolean; texto: string } | null>(null);
  const [guardando, startTransition] = useTransition();
  // Cambios sin guardar en este navegador (un presupuesto nuevo a medias o cambios en uno existente).
  const sinGuardar = useBorradoresSinGuardar();

  function cambiar(p: FilaPresupuesto, nuevo: Estado) {
    const anterior = estados[p.id] ?? p.estado;
    setEstados((e) => ({ ...e, [p.id]: nuevo }));
    startTransition(async () => {
      // Aprobar uno sin aprobar valida y congela (igual que el botón del editor).
      const r = nuevo === "aprobado" && !estaCongelado(anterior) ? await aprobarPresupuesto(p.id) : await cambiarEstado(p.id, nuevo);
      if (r?.ok) {
        setAviso({ ok: true, texto: `${p.codigo ?? p.titulo}: ${ETIQUETA_ESTADO[nuevo]}` });
        router.refresh();
      } else {
        setEstados((e) => ({ ...e, [p.id]: anterior }));
        setAviso({ ok: false, texto: `${p.codigo ?? p.titulo}: ${r?.mensaje ?? "no se pudo cambiar el estado"}` });
      }
    });
  }
  function desaprobar(p: FilaPresupuesto) {
    startTransition(async () => {
      const r = await desaprobarPresupuesto(p.id);
      setAviso({ ok: !!r?.ok, texto: `${p.codigo ?? p.titulo}: ${r?.mensaje ?? "no se pudo desaprobar"}` });
      if (r?.ok) router.refresh();
    });
  }
  const [orden, setOrden] = useState<{ col: Columna; asc: boolean } | null>(null);
  const set = (k: keyof Filtros, v: string) => setF((prev) => ({ ...prev, [k]: v, ...(k === "cliente" ? { marca: "" } : {}) }));

  // Opciones de cada desplegable: lo que aparece en los presupuestos, A → Z (OTROS al final).
  const opciones = useMemo(
    () => ({
      cliente: unicos(filas.map((x) => x.cliente)),
      marca: unicos(filas.filter((x) => !f.cliente || x.cliente === f.cliente).map((x) => x.marca)),
      area: unicos(filas.map((x) => x.area)),
      responsable: unicos(filas.map((x) => x.responsable)),
      estado: ESTADOS_COMERCIALES.filter((e) => filas.some((x) => estadoComercial(x.estado) === e)),
      ejecucion: ETAPAS_EJECUCION.filter((e) => filas.some((x) => x.estado === e)),
    }),
    [filas, f.cliente],
  );

  const pasa = (x: FilaPresupuesto) => {
    const texto = normalizar(f.texto.trim());
    return (
        (!texto || normalizar([x.codigo, x.titulo, x.cliente, x.marca].filter(Boolean).join(" ")).includes(texto)) &&
        (!f.cliente || x.cliente === f.cliente) &&
        (!f.marca || x.marca === f.marca) &&
        (!f.area || x.area === f.area) &&
        (!f.estado || estadoComercial(x.estado) === f.estado) &&
        (!f.ejecucion || x.estado === f.ejecucion) &&
        (!f.responsable || x.responsable === f.responsable) &&
        enRango(x.fechaElaboracion, f.elaboracionDesde, f.elaboracionHasta) &&
        enRango(x.fechaEvento ?? x.fechaCertificacion, f.eventoDesde, f.eventoHasta)
    );
  };
  const cuenta = (t: Pestana) => filas.filter((x) => pasa(x) && enPestana(estados[x.id] ?? x.estado, t)).length;
  const visibles = useMemo(() => {
    const filtradas = filas.filter((x) => pasa(x) && enPestana(x.estado, tab));
    if (!orden) return conAgregadosDebajo(filtradas);
    return conAgregadosDebajo([...filtradas].sort((a, b) => {
      const va = valorOrden(a, orden.col);
      const vb = valorOrden(b, orden.col);
      if (va == null || vb == null) return va == null ? (vb == null ? 0 : 1) : -1;
      const c =
        typeof va === "number" && typeof vb === "number"
          ? va - vb
          : // Cliente y después marca, cada uno A → Z con OTROS al final.
            alfabetico(String(va), String(vb)) || (orden.col === "cliente" ? alfabetico(a.marca ?? "", b.marca ?? "") : 0);
      return orden.asc ? c : -c;
    }));
    // eslint-disable-next-line react-hooks/exhaustive-deps -- pasa depende de f
  }, [filas, f, orden, tab]);

  const hayFiltros = Object.values(f).some(Boolean);
  const totalVenta = visibles.reduce((s, x) => s + x.venta, 0);

  // Primer clic: montos y fechas de mayor a menor, textos de A a Z. Segundo clic: al revés.
  function ordenarPor(col: Columna, numero?: boolean) {
    const deMayorAMenor = numero || col.startsWith("fecha");
    setOrden((prev) => (prev?.col === col ? { col, asc: !prev.asc } : { col, asc: !deMayorAMenor }));
  }

  // Funciones (no componentes) para que los inputs no se vuelvan a montar y pierdan el foco al escribir.
  const desplegable = (k: keyof Filtros, etiqueta: string, valores: readonly string[], mostrar = (v: string) => v) => (
    <div key={k} className="w-40 text-sm text-zinc-900">
      <SelectorBuscable etiqueta={etiqueta} placeholder={etiqueta} ordenar={k !== "estado" && k !== "ejecucion"} valor={f[k] || null} opciones={[{ valor: "", texto: `${etiqueta}: todos` }, ...valores.map((v) => ({ valor: v, texto: mostrar(v) }))]} onCambio={(v) => set(k, v ?? "")} />
    </div>
  );

  const rango = (etiqueta: string, desde: keyof Filtros, hasta: keyof Filtros) => (
    <div key={desde} className="text-xs text-zinc-500">
      {etiqueta}
      <div className="mt-1 flex items-center gap-1">
        <input type="date" min={PRIMER_DIA} className="input w-36" aria-label={`${etiqueta} desde`} value={f[desde]} onChange={(e) => set(desde, e.target.value)} />
        <span>a</span>
        <input type="date" min={PRIMER_DIA} className="input w-36" aria-label={`${etiqueta} hasta`} value={f[hasta]} onChange={(e) => set(hasta, e.target.value)} />
      </div>
    </div>
  );
  const conFechas = !!(f.elaboracionDesde || f.elaboracionHasta || f.eventoDesde || f.eventoHasta);
  const titulos: { col: Columna; titulo: string; numero?: boolean; clase?: string }[] = [
    { col: "titulo", titulo: "Proyecto" },
    { col: "cliente", titulo: "Cliente" },
    { col: "responsable", titulo: "Resp." },
    { col: "fechaElaboracion", titulo: "Fecha" },
    { col: "estado", titulo: "Estado" },
    { col: "ejecucion", titulo: "Ejecución" },
    { col: "venta", titulo: "Venta", numero: true, clase: "text-right" },
    { col: "margen", titulo: "Margen", numero: true, clase: "text-right" },
  ];
  const celda = "td py-1.5 whitespace-nowrap";
  const pill = "cursor-pointer appearance-none rounded-full border px-2.5 py-0.5 text-xs font-semibold";

  return (
    <div className="space-y-3">
      <VolverAlPanel />
      <nav className="flex gap-1 overflow-x-auto border-b border-zinc-200" aria-label="Qué presupuestos ver">
        {PESTANAS.map((x) => (
          <button
            key={x.id}
            type="button"
            onClick={() => setTab(x.id)}
            title={"ayuda" in x ? x.ayuda : undefined}
            aria-current={tab === x.id ? "page" : undefined}
            className={`-mb-px flex items-center gap-1.5 whitespace-nowrap border-b-2 px-3.5 py-2 text-sm font-medium ${tab === x.id ? "border-quo-500 text-quo-600" : "border-transparent text-zinc-500 hover:text-zinc-900"}`}
          >
            {x.titulo}
            <span className={`rounded-full px-1.5 text-[11px] ${tab === x.id ? "bg-quo-50 text-quo-600" : "bg-zinc-100 text-zinc-500"}`}>{cuenta(x.id)}</span>
          </button>
        ))}
      </nav>

      <div className="flex flex-wrap items-center gap-2">
        <input className="input w-64" placeholder="🔍 Buscar ID, proyecto, cliente o marca" aria-label="Buscar" value={f.texto} onChange={(e) => set("texto", e.target.value)} />
        {desplegable("cliente", "Cliente", opciones.cliente)}
        {f.cliente && opciones.marca.length > 1 && desplegable("marca", "Marca", opciones.marca)}
        {desplegable("area", "Área", opciones.area)}
        {desplegable("responsable", "Responsable", opciones.responsable)}
        {f.estado && desplegable("estado", "Estado", opciones.estado, (e) => ETIQUETA_ESTADO[e as Estado])}
        {f.ejecucion && desplegable("ejecucion", "Ejecución", opciones.ejecucion, (e) => ETIQUETA_EJECUCION[e as (typeof ETAPAS_EJECUCION)[number]])}
        <details className="relative" data-desplegable>
          <summary className={`input flex w-auto cursor-pointer list-none items-center gap-1 text-sm [&::-webkit-details-marker]:hidden ${conFechas ? "border-quo-500 text-quo-600" : "text-zinc-500"}`}>
            📅 Fechas{conFechas ? " (filtradas)" : ""} ▾
          </summary>
          <div className="absolute left-0 z-30 mt-1 space-y-3 rounded-lg border border-zinc-200 bg-white p-3 shadow-lg">
            {rango("Elaboración", "elaboracionDesde", "elaboracionHasta")}
            {rango("Evento / certificación", "eventoDesde", "eventoHasta")}
          </div>
        </details>
        {hayFiltros && <button type="button" className="text-xs text-zinc-500 underline hover:text-zinc-900" onClick={() => setF(FILTROS_VACIOS)}>Limpiar filtros</button>}
        {orden && <button type="button" className="text-xs text-zinc-500 underline hover:text-zinc-900" onClick={() => setOrden(null)}>Volver al orden por ID</button>}
        <span className="flex-1" />
        <button
          type="button"
          className="btn-sec"
          disabled={!visibles.length}
          title="Baja a Excel los presupuestos que se ven, con los filtros y el orden elegidos"
          onClick={() => descargarXlsx(`presupuestos-${hoy()}`, "Presupuestos", COLUMNAS_EXCEL, visibles.map((x) => ({ ...x, estado: estados[x.id] ?? x.estado })))}
        >
          ⬇ Excel
        </button>
      </div>

      {aviso && (
        <p className={`rounded-lg px-3 py-2 text-sm ${aviso.ok ? "bg-green-50 text-green-800" : "bg-red-50 text-red-800"}`} role="status">
          {aviso.texto}
        </p>
      )}

      <div className="card p-0">
        <table className="w-full text-sm">
          <thead className="bg-zinc-50">
            <tr>
              {titulos.map(({ col, titulo, numero, clase }) => (
                <th key={col} className={`th py-1.5 text-[11px] ${clase ?? ""}`} aria-sort={orden?.col === col ? (orden.asc ? "ascending" : "descending") : undefined}>
                  <button type="button" className="inline-flex items-center gap-1 uppercase hover:text-zinc-900" onClick={() => ordenarPor(col, numero)} title="Ordenar">
                    {titulo}
                    {col === "margen" && <Ayuda texto="Margen: lo que le queda a la agencia (venta − costo − impuestos) sobre la venta, igual que en el Resumen del presupuesto. No es el markup: el markup es por cuánto se multiplica el costo (ej. 1,4)." />}
                    {orden?.col === col && <span className="text-zinc-900">{orden.asc ? "▲" : "▼"}</span>}
                  </button>
                </th>
              ))}
            </tr>
          </thead>
          <tbody>
            {/* Presupuesto nuevo empezado y sin guardar (en este navegador): primero, en ámbar. */}
            {sinGuardar.borradores.nuevo && (() => {
              const n = sinGuardar.borradores.nuevo;
              return (
                <tr className="cursor-pointer bg-amber-50 hover:bg-amber-100" onClick={() => router.push("/presupuestos/nuevo")} title="Abrir y seguir cargándolo">
                  <td className="td border-l-4 border-l-amber-400 py-1.5">
                    <span className="font-medium">{n.titulo || <i className="font-normal text-zinc-500">sin nombre</i>}</span>
                    <span className="ml-2 whitespace-nowrap rounded-full bg-amber-200 px-2 py-0.5 text-[11px] font-semibold text-amber-900">a medias · sin guardar</span>
                  </td>
                  <td className={celda}>
                    {(n.cliente_id && nombres.clientes[n.cliente_id]) || "—"}
                    {n.marca && <span className="text-xs text-zinc-500"> · {n.marca}</span>}
                  </td>
                  <td className={celda}>{n.responsable ? <Iniciales nombre={n.responsable} /> : "—"}</td>
                  <td className={celda}>{fechaCorta(n.fecha_elaboracion ?? null)}</td>
                  <td className="td py-1.5 text-xs text-amber-900" colSpan={4}>
                    Empezado el {fechaHora(n.guardadoEn)} ·{" "}
                    <button
                      type="button"
                      className="underline hover:text-amber-950"
                      onClick={(e) => {
                        e.stopPropagation();
                        if (window.confirm("¿Descartar el presupuesto nuevo sin guardar? Se pierde lo que cargaste.")) sinGuardar.descartar("nuevo");
                      }}
                    >
                      Descartar
                    </button>
                  </td>
                </tr>
              );
            })()}
            {visibles.map((p) => {
              const actual = estados[p.id] ?? p.estado;
              const comercial = estadoComercial(actual);
              const aprobado = estaCongelado(actual);
              const margen = margenDe(p);
              return (
                <tr
                  key={p.id}
                  className={`cursor-pointer ${sinGuardar.borradores[p.id] ? "bg-amber-50 hover:bg-amber-100" : "hover:bg-zinc-50"}`}
                  onClick={() => router.push(`/presupuestos/${p.id}`)}
                >
                  <td className={`td max-w-[18rem] py-1.5 min-[1500px]:max-w-[24rem] ${sinGuardar.borradores[p.id] ? "border-l-4 border-l-amber-400" : ""}`}>
                    <div className="flex items-baseline gap-1.5 overflow-hidden">
                      {p.agregadoDe && <span className="text-zinc-400">↳</span>}
                      <span className="size-2 shrink-0 translate-y-[-1px] rounded-full" style={{ background: p.areaColor ?? "#a1a1aa" }} title={p.area ?? undefined} aria-label={p.area ?? undefined} />
                      <Link className="truncate font-medium hover:underline" href={`/presupuestos/${p.id}`} title={`${p.titulo} · ${p.codigo ?? ""}`}>{p.titulo}</Link>
                      <span className="hidden shrink-0 font-mono text-[11px] text-zinc-400 min-[1700px]:inline">{p.codigo}</span>
                      {p.agregadoDe && <span className="shrink-0 rounded-full bg-sky-100 px-2 py-0.5 text-[11px] font-semibold text-sky-800" title="Pedido extra del cliente sobre otro presupuesto">agregado</span>}
                      {sinGuardar.borradores[p.id] && (
                        <span className="shrink-0 rounded-full bg-amber-200 px-2 py-0.5 text-[11px] font-semibold text-amber-900" title="Hay cambios sin guardar en este navegador: abrilo y tocá Guardar">sin guardar</span>
                      )}
                    </div>
                  </td>
                  <td className="td max-w-[11rem] truncate py-1.5 min-[1500px]:max-w-[16rem]" title={[p.cliente, p.marca].filter(Boolean).join(" · ")}>
                    {p.cliente ?? "—"}
                    {p.marca && <span className="text-xs text-zinc-500"> · {p.marca}</span>}
                  </td>
                  <td className={celda}>{p.responsable ? <Iniciales nombre={p.responsable} /> : <span className="text-zinc-300">—</span>}</td>
                  <td className={celda} title={`Elaborado ${fecha(p.fechaElaboracion)}${p.fechaEvento ? ` · evento ${fecha(p.fechaEvento)}` : p.fechaCertificacion ? ` · certificación ${fecha(p.fechaCertificacion)}` : ""}`}>
                    {fechaCorta(p.fechaElaboracion)}
                  </td>
                  <td className={celda} onClick={(e) => e.stopPropagation()}>
                    <span className="inline-flex items-center gap-1">
                      <select
                        className={`${pill} w-[6.5rem] ${COLOR_ESTADO[comercial]}`}
                        value={comercial}
                        disabled={guardando}
                        aria-label={`Estado de ${p.codigo ?? p.titulo}`}
                        onChange={(e) => {
                          const v = e.target.value;
                          if (v === comercial) return;
                          if (v === "desaprobar") {
                            e.target.value = comercial;
                            if (window.confirm("¿Desaprobar este presupuesto?\n\nVuelve a Enviado y se puede editar todo. Sale de Facturación hasta que lo vuelvas a aprobar (la OC y los comentarios se conservan). Solo se puede si todavía no tiene FC.")) desaprobar(p);
                            return;
                          }
                          cambiar(p, v as Estado);
                        }}
                      >
                        {opcionesComerciales(actual).map((e) => <option key={e} value={e} className="bg-white text-zinc-900">{ETIQUETA_ESTADO[e]}</option>)}
                        {aprobado && <option value="desaprobar" className="bg-white text-zinc-900">Desaprobar (volver a Enviado)</option>}
                      </select>
                      {p.version > 1 && <span className="text-[11px] text-zinc-400">v{p.version}</span>}
                      {p.costosCerrados && <span className="text-xs" title="Costos cerrados: ya no se le imputan compras ni horas">🔒</span>}
                      {actual === "enviado" && p.fechaEnvio && (() => {
                        const dias = diasEntre(p.fechaEnvio, hoy());
                        const sinRespuesta = dias >= DIAS_SIN_RESPUESTA;
                        return (
                          <span className={`text-[11px] ${sinRespuesta ? "font-semibold text-red-700" : "text-zinc-400"}`} title={`Enviado el ${fecha(p.fechaEnvio)}${sinRespuesta ? " · sin respuesta" : ""}`}>
                            {dias} d
                          </span>
                        );
                      })()}
                    </span>
                  </td>
                  <td className={celda} onClick={(e) => e.stopPropagation()}>
                    {aprobado ? (
                      <span className="inline-flex items-center gap-1">
                        <select
                          className={`${pill} ${COLOR_EJECUCION[actual as (typeof ETAPAS_EJECUCION)[number]]}`}
                          value={actual}
                          disabled={guardando}
                          aria-label={`Ejecución de ${p.codigo ?? p.titulo}`}
                          onChange={(e) => cambiar(p, e.target.value as Estado)}
                        >
                          {ETAPAS_EJECUCION.map((e) => <option key={e} value={e} className="bg-white text-zinc-900">{ETIQUETA_EJECUCION[e]}</option>)}
                        </select>
                        {p.facturacion && p.facturacion !== "facturado" && (
                          <Link
                            href={`/facturacion?mostrar=pendiente&cliente=${encodeURIComponent(p.cliente ?? "")}`}
                            className="whitespace-nowrap text-[11px] text-quo-600 hover:underline"
                            title={p.facturacion === "parcial" ? "Facturado en parte: ir a Facturación" : "Pendiente de facturar: ir a Facturación"}
                          >
                            facturar →
                          </Link>
                        )}
                      </span>
                    ) : (
                      <span className="text-zinc-300">—</span>
                    )}
                  </td>
                  <td className={`${celda} text-right font-semibold tabular-nums`}>{pesos(p.venta)}</td>
                  <td
                    className={`${celda} text-right text-xs font-semibold tabular-nums ${margen == null ? "text-zinc-300" : margen < 10 ? "text-red-700" : margen < 20 ? "text-amber-700" : "text-green-700"}`}
                    title={`Costo presupuestado ${pesos(p.costo)}${p.costoReal != null ? ` · costo real ${pesos(p.costoReal)}` : ""}`}
                  >
                    {margen == null ? "—" : `${Math.round(margen)} %`}
                  </td>
                </tr>
              );
            })}
            {!visibles.length && (
              <tr>
                <td colSpan={titulos.length} className="td py-6 text-center text-sm text-zinc-500">
                  {filas.length ? "Ningún presupuesto acá con esos filtros." : "Todavía no hay presupuestos guardados."}
                </td>
              </tr>
            )}
          </tbody>
          {visibles.length > 1 && (
            <tfoot>
              <tr className="border-t border-zinc-200 font-semibold">
                <td className="td text-zinc-500" colSpan={6}>{visibles.length} presupuestos</td>
                <td className="td whitespace-nowrap text-right tabular-nums">{pesos(totalVenta)}</td>
                <td className="td" />
              </tr>
            </tfoot>
          )}
        </table>
      </div>
    </div>
  );
}

/** Responsable como iniciales en un círculo (nombre completo al pasar el mouse). */
function Iniciales({ nombre }: { nombre: string }) {
  return (
    <span className="inline-flex size-6 items-center justify-center rounded-full bg-quo-50 text-[10.5px] font-bold text-quo-600" title={nombre}>
      {iniciales(nombre)}
    </span>
  );
}

/** "2026-12-10" → "10/12" (con el año si no es el actual). */
function fechaCorta(f: string | null) {
  if (!f) return "—";
  const anio = f.slice(0, 4);
  return `${f.slice(8, 10)}/${f.slice(5, 7)}${anio !== hoy().slice(0, 4) ? `/${anio.slice(2)}` : ""}`;
}
