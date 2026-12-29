"use client";

import { EtiquetaArea } from "@/components/etiqueta-area";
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
import { DIAS_SIN_RESPUESTA, diasEntre, fecha, hoy, pesos, PRIMER_DIA, textoDias } from "@/lib/formato";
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
  | "estado" | "ejecucion" | "costo" | "venta" | "costoReal";

const COLUMNAS: { col: Columna; titulo: string; numero?: boolean }[] = [
  { col: "codigo", titulo: "ID" },
  { col: "cliente", titulo: "Cliente / marca" },
  { col: "titulo", titulo: "Proyecto" },
  { col: "responsable", titulo: "Responsable" },
  { col: "area", titulo: "Área" },
  { col: "fechaElaboracion", titulo: "Elaboración" },
  { col: "fechaEvento", titulo: "Evento" },
  { col: "estado", titulo: "Estado" },
  { col: "ejecucion", titulo: "Ejecución" },
  { col: "costo", titulo: "Costo", numero: true },
  { col: "venta", titulo: "Venta", numero: true },
  { col: "costoReal", titulo: "Costo real", numero: true },
];

/** Columnas que se muestran dentro de otra (el área debajo del proyecto, el evento debajo de la elaboración). */
const JUNTO_A: Partial<Record<Columna, Columna>> = { area: "titulo", fechaEvento: "fechaElaboracion", costoReal: "costo" };
const COLUMNAS_VISIBLES = COLUMNAS.filter(({ col }) => !JUNTO_A[col]).length;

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
    case "ejecucion": return estaCongelado(f.estado) ? ETAPAS_EJECUCION.indexOf(f.estado as (typeof ETAPAS_EJECUCION)[number]) : null;
    default: return f[col];
  }
}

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
  const [f, setF] = useState<Filtros>(desdeUrl);
  // Si se vuelve a entrar con otros filtros en la URL (la pantalla queda en memoria), se aplican.
  const [url, setUrl] = useState(params.toString());
  if (url !== params.toString()) {
    setUrl(params.toString());
    setF(desdeUrl());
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

  const visibles = useMemo(() => {
    const texto = normalizar(f.texto.trim());
    const filtradas = filas.filter(
      (x) =>
        (!texto || normalizar([x.codigo, x.titulo, x.cliente, x.marca].filter(Boolean).join(" ")).includes(texto)) &&
        (!f.cliente || x.cliente === f.cliente) &&
        (!f.marca || x.marca === f.marca) &&
        (!f.area || x.area === f.area) &&
        (!f.estado || estadoComercial(x.estado) === f.estado) &&
        (!f.ejecucion || x.estado === f.ejecucion) &&
        (!f.responsable || x.responsable === f.responsable) &&
        enRango(x.fechaElaboracion, f.elaboracionDesde, f.elaboracionHasta) &&
        enRango(x.fechaEvento ?? x.fechaCertificacion, f.eventoDesde, f.eventoHasta),
    );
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
  }, [filas, f, orden]);

  const hayFiltros = Object.values(f).some(Boolean);
  const totalCosto = visibles.reduce((s, x) => s + x.costo, 0);
  const totalVenta = visibles.reduce((s, x) => s + x.venta, 0);

  // Primer clic: montos y fechas de mayor a menor, textos de A a Z. Segundo clic: al revés.
  function ordenarPor(col: Columna, numero?: boolean) {
    const deMayorAMenor = numero || col.startsWith("fecha");
    setOrden((prev) => (prev?.col === col ? { col, asc: !prev.asc } : { col, asc: !deMayorAMenor }));
  }

  // Funciones (no componentes) para que los inputs no se vuelvan a montar y pierdan el foco al escribir.
  const desplegable = (k: keyof Filtros, etiqueta: string, valores: readonly string[], mostrar = (v: string) => v) => (
    <label key={k} className="text-xs text-zinc-500">
      {etiqueta}
      <div className="mt-1 w-44 text-sm text-zinc-900">
        <SelectorBuscable etiqueta={etiqueta} ordenar={k !== "estado" && k !== "ejecucion"} valor={f[k]} opciones={[{ valor: "", texto: "Todos" }, ...valores.map((v) => ({ valor: v, texto: mostrar(v) }))]} onCambio={(v) => set(k, v ?? "")} />
      </div>
    </label>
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

  return (
    <div className="space-y-3">
      <VolverAlPanel />
      <div className="card flex flex-wrap items-end gap-3">
        <label className="text-xs text-zinc-500">
          Buscar
          <input className="input mt-1 block w-56" placeholder="ID, proyecto, cliente o marca" value={f.texto} onChange={(e) => set("texto", e.target.value)} />
        </label>
        {desplegable("cliente", "Cliente", opciones.cliente)}
        {desplegable("marca", "Marca", opciones.marca)}
        {desplegable("area", "Área", opciones.area)}
        {desplegable("estado", "Estado", opciones.estado, (e) => ETIQUETA_ESTADO[e as Estado])}
        {desplegable("ejecucion", "Ejecución", opciones.ejecucion, (e) => ETIQUETA_EJECUCION[e as (typeof ETAPAS_EJECUCION)[number]])}
        {desplegable("responsable", "Responsable", opciones.responsable)}
        {rango("Elaboración", "elaboracionDesde", "elaboracionHasta")}
        {rango("Evento / certificación", "eventoDesde", "eventoHasta")}
        {hayFiltros && <button type="button" className="btn-sec" onClick={() => setF(FILTROS_VACIOS)}>Limpiar filtros</button>}
      </div>

      {aviso && (
        <p className={`rounded-md px-3 py-2 text-sm ${aviso.ok ? "bg-green-50 text-green-800" : "bg-red-50 text-red-800"}`} role="status">
          {aviso.texto}
        </p>
      )}
      <div className="flex flex-wrap items-center justify-between gap-2">
        <p className="text-sm text-zinc-500">
          {visibles.length === filas.length ? `${filas.length} presupuestos` : `${visibles.length} de ${filas.length} presupuestos`}
          {" · "}Clic en el título de una columna para ordenar.
        </p>
        <button
          type="button"
          className="btn-sec"
          disabled={!visibles.length}
          title="Baja a Excel los presupuestos que se ven, con los filtros y el orden elegidos"
          onClick={() => descargarXlsx(`presupuestos-${hoy()}`, "Presupuestos", COLUMNAS_EXCEL, visibles.map((x) => ({ ...x, estado: estados[x.id] ?? x.estado })))}
        >
          Descargar Excel
        </button>
      </div>

      <div className="card overflow-x-auto p-0">
        {/* Para que entre sin barra al costado: el área va debajo del proyecto y las dos fechas en una columna. */}
        <table className="w-full min-w-[1000px]">
          <thead>
            <tr>
              {COLUMNAS.filter(({ col }) => !JUNTO_A[col]).map(({ col }) => {
                const juntas = [col, ...COLUMNAS.filter((c) => JUNTO_A[c.col] === col).map((c) => c.col)];
                return (
                  <th key={col} className="th text-center" aria-sort={juntas.includes(orden?.col as Columna) ? (orden!.asc ? "ascending" : "descending") : undefined}>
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
            </tr>
          </thead>
          <tbody>
            {/* Presupuesto nuevo empezado y sin guardar (en este navegador): primero, en ámbar. */}
            {sinGuardar.borradores.nuevo && (() => {
              const n = sinGuardar.borradores.nuevo;
              return (
                <tr className="cursor-pointer bg-amber-100/70 hover:bg-amber-100" onClick={() => router.push("/presupuestos/nuevo")} title="Abrir y seguir cargándolo">
                  <td className="td whitespace-nowrap border-l-4 border-l-amber-400 text-xs italic text-amber-800">sin ID</td>
                  <td className="td">
                    {(n.cliente_id && nombres.clientes[n.cliente_id]) || "—"}
                    {n.marca && <span className="text-zinc-500"> · {n.marca}</span>}
                  </td>
                  <td className="td min-w-44 font-medium">
                    {n.titulo || <i className="font-normal text-zinc-500">sin nombre</i>}
                    <span className="ml-2 whitespace-nowrap rounded-full bg-amber-200 px-2 py-0.5 text-[11px] font-semibold text-amber-900">a medias · sin guardar</span>
                    {n.area_id && <span className="mt-1 block font-normal"><EtiquetaArea nombre={nombres.areas[n.area_id]} color={nombres.coloresArea?.[n.area_id]} /></span>}
                  </td>
                  <td className="td">{n.responsable ?? "—"}</td>
                  <td className="td whitespace-nowrap"><Fechas elaboracion={n.fecha_elaboracion ?? null} evento={n.fecha_evento ?? null} certificacion={null} /></td>
                  <td className="td text-xs text-amber-900" colSpan={2}>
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
                  <td className="td text-right text-zinc-400" colSpan={2}>—</td>
                </tr>
              );
            })()}
            {visibles.map((p) => (
              <tr
                key={p.id}
                className={`cursor-pointer ${sinGuardar.borradores[p.id] ? "bg-amber-100/70 hover:bg-amber-100" : "hover:bg-zinc-50"}`}
                onClick={() => router.push(`/presupuestos/${p.id}`)}
              >
                <td className={`td max-w-[8.5rem] font-mono text-xs ${sinGuardar.borradores[p.id] ? "border-l-4 border-l-amber-400" : ""}`}>
                  {p.agregadoDe && <span className="text-zinc-400">↳ </span>}
                  <Link className="hover:underline" href={`/presupuestos/${p.id}`}>{p.codigo}</Link>
                </td>
                <td className="td">{p.cliente ?? "—"}{p.marca && <span className="text-zinc-500"> · {p.marca}</span>}</td>
                <td className="td min-w-44 font-medium">
                  {p.titulo}
                  {p.agregadoDe && <span className="ml-2 whitespace-nowrap rounded-full bg-sky-100 px-2 py-0.5 text-[11px] font-semibold text-sky-800" title="Pedido extra del cliente sobre otro presupuesto">agregado</span>}
                  {sinGuardar.borradores[p.id] && (
                    <span className="ml-2 whitespace-nowrap rounded-full bg-amber-200 px-2 py-0.5 text-[11px] font-semibold text-amber-900" title="Hay cambios sin guardar en este navegador: abrilo y tocá Guardar borrador">
                      a medias · cambios sin guardar
                    </span>
                  )}
                  {p.area && <span className="mt-1 block font-normal"><EtiquetaArea nombre={p.area} color={p.areaColor} /></span>}
                </td>
                <td className="td">{p.responsable ?? "—"}</td>
                <td className="td whitespace-nowrap"><Fechas elaboracion={p.fechaElaboracion} evento={p.fechaEvento} certificacion={p.fechaCertificacion} /></td>
                {(() => {
                  const actual = estados[p.id] ?? p.estado;
                  const comercial = estadoComercial(actual);
                  const aprobado = estaCongelado(actual);
                  const clase = "cursor-pointer rounded-md border px-2 py-1 text-xs font-medium";
                  return (
                    <>
                      <td className="td whitespace-nowrap" onClick={(e) => e.stopPropagation()}>
                        <select
                          className={`${clase} w-[6.5rem] ${COLOR_ESTADO[comercial]}`}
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
                        {p.version > 1 && <span className="ml-1 text-xs text-zinc-500">v{p.version}</span>}
                        {p.costosCerrados && <span className="ml-1 text-xs text-zinc-500" title="Costos cerrados: ya no se le imputan compras ni horas">🔒 costos cerrados</span>}
                        {actual === "enviado" && p.fechaEnvio && (() => {
                          const dias = diasEntre(p.fechaEnvio, hoy());
                          const sinRespuesta = dias >= DIAS_SIN_RESPUESTA;
                          return (
                            <span className={`block whitespace-normal text-[11px] ${sinRespuesta ? "font-semibold text-red-700" : "text-zinc-500"}`} title={`Enviado el ${fecha(p.fechaEnvio)}`}>
                              {textoDias(dias)}{sinRespuesta ? " · sin respuesta" : ""}
                            </span>
                          );
                        })()}
                      </td>
                      <td className="td whitespace-nowrap" onClick={(e) => e.stopPropagation()}>
                        {aprobado ? (
                          <select
                            className={`${clase} ${COLOR_EJECUCION[actual as (typeof ETAPAS_EJECUCION)[number]]}`}
                            value={actual}
                            disabled={guardando}
                            aria-label={`Ejecución de ${p.codigo ?? p.titulo}`}
                            onChange={(e) => cambiar(p, e.target.value as Estado)}
                          >
                            {ETAPAS_EJECUCION.map((e) => <option key={e} value={e} className="bg-white text-zinc-900">{ETIQUETA_EJECUCION[e]}</option>)}
                          </select>
                        ) : null}
                        {p.facturacion && p.facturacion !== "facturado" && (
                          <Link
                            href={`/facturacion?mostrar=pendiente&cliente=${encodeURIComponent(p.cliente ?? "")}`}
                            onClick={(e) => e.stopPropagation()}
                            className="mt-1 block w-fit rounded-full border border-amber-200 bg-amber-50 px-2 py-0.5 text-[11px] font-semibold text-amber-800 hover:underline"
                          >
                            {p.facturacion === "parcial" ? "Facturado en parte" : "Pendiente de facturar"}
                          </Link>
                        )}
                        {!aprobado && <span className="text-xs text-zinc-400" title="Se completa cuando el presupuesto está aprobado">—</span>}
                      </td>
                    </>
                  );
                })()}
                <td className="td whitespace-nowrap text-right tabular-nums">
                  {pesos(p.costo)}
                  {p.costoReal != null && (
                    <Link className="block text-xs text-zinc-500 hover:underline" href={`/presupuestos/${p.id}/costos`} onClick={(e) => e.stopPropagation()} title="Costo real">Real {pesos(p.costoReal)}</Link>
                  )}
                </td>
                <td className="td whitespace-nowrap text-right tabular-nums">{pesos(p.venta)}</td>
              </tr>
            ))}
            {!visibles.length && (
              <tr>
                <td colSpan={COLUMNAS_VISIBLES} className="td py-6 text-center text-sm text-zinc-500">
                  {filas.length ? "Ningún presupuesto coincide con los filtros." : "Todavía no hay presupuestos guardados."}
                </td>
              </tr>
            )}
          </tbody>
          {visibles.length > 1 && (
            <tfoot>
              <tr className="border-t border-zinc-200 font-semibold">
                <td className="td" colSpan={7}>Total de lo que se ve</td>
                <td className="td text-right tabular-nums">{pesos(totalCosto)}</td>
                <td className="td text-right tabular-nums">{pesos(totalVenta)}</td>
              </tr>
            </tfoot>
          )}
        </table>
      </div>
    </div>
  );
}

/** Elaboración y, debajo, el evento (o la certificación en Trade). */
function Fechas({ elaboracion, evento, certificacion }: { elaboracion: string | null; evento: string | null; certificacion: string | null }) {
  return (
    <>
      {fecha(elaboracion)}
      <span className="block text-xs text-zinc-500">
        {evento || !certificacion ? <>Evento {fecha(evento)}</> : <span title="Fecha de certificación">Cert. {fecha(certificacion)}</span>}
      </span>
    </>
  );
}
