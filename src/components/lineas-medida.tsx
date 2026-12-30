"use client";

import { SelectorBuscable } from "@/components/selector-buscable";
import Link from "next/link";
import { Fragment, type ReactNode } from "react";
import type { LineaInput } from "@/app/actions";
import { CampoNumero } from "@/components/campo-numero";
import { CampoPesos } from "@/components/campo-pesos";
import { decimal, fecha, pesos } from "@/lib/formato";
import { metros2, type Comparacion } from "@/lib/medidas";
import { AccionesLinea, type Arrastre } from "@/components/flechas-linea";
import type { Parametros, Resultado } from "@/lib/presupuesto-calc";
import { CampoComentario } from "@/components/campo-comentario";
import { ProveedorAprobado } from "@/components/proveedor-aprobado";

/** Medida de una línea del editor, para calcular y comparar. */
export const medidaDe = (l: LineaInput) => ({
  conceptoId: l.concepto_id,
  concepto: l.concepto,
  proveedor: l.proveedor,
  base: l.base ?? null,
  altura: l.altura ?? null,
  piezas: l.cantidad,
  cotizacionTotal: l.cotizacion_total ?? null,
});

/** Las medidas se cargan en centímetros y se guardan en metros (con precisión de milímetro). */
const aCm = (m: number | null | undefined) => (m == null ? null : Math.round(m * 1000) / 10);
const aMetros = (cm: number | null) => (cm ? Math.round(cm * 10) / 1000 : null);

/** "11 % más caro" / "5 % más barato" / "igual", con color. */
function Diferencia({ pct }: { pct: number }) {
  const n = Math.round(pct);
  if (n === 0) return <b className="text-zinc-700">igual</b>;
  return n > 0 ? (
    <b className={n > 10 ? "text-amber-700" : "text-zinc-700"}>{decimal(n)} % más caro</b>
  ) : (
    <b className="text-emerald-700">{decimal(-n)} % más barato</b>
  );
}

const LinkPpto = ({ id, codigo }: { id: string; codigo: string | null }) => (
  <Link className="font-semibold underline" href={`/presupuestos/${id}`} target="_blank">{codigo ?? "otro presupuesto"}</Link>
);

/** Frases de comparación debajo de una línea: costo vs. otras cotizaciones y qué pasa con el precio al cliente. */
/** `columnas`: las de la tabla (con ancho fijo, un colSpan de más agrega columnas vacías). */
function Comparaciones({ l, c, markup, params, columnas }: { l: LineaInput; c: Comparacion; markup: number; params: Parametros; columnas: number }) {
  const frases: { tono: "info" | "ok" | "alerta"; texto: ReactNode }[] = [];
  const unidad = c.unitario?.por === "pieza" ? "por unidad" : "por m²";

  // 0) Sin proveedor no se puede aprobar ni comparar con sus cotizaciones anteriores.
  if (!l.proveedor) {
    frases.push({
      tono: "alerta",
      texto: <>Elegí el <b>proveedor</b>: es obligatorio para aprobar el presupuesto y para comparar con lo que cobró otras veces.</>,
    });
  }

  // 1) Costo: ¿cuánto cobró este proveedor la última vez? ¿y el promedio de todos?
  if (c.ultimaDelProveedor) {
    const u = c.ultimaDelProveedor;
    frases.push({
      tono: "info",
      texto: (
        <>
          <b>{l.proveedor}</b> la última vez cobró <b>{pesos(u.valor)} {unidad}</b> ({fecha(u.fecha)}, <LinkPpto id={u.presupuestoId} codigo={u.codigo} />)
          {" → "}hoy está <Diferencia pct={u.difPct} />.
        </>
      ),
    });
  } else if (c.unitario && l.proveedor) {
    frases.push({ tono: "info", texto: <>Es la primera vez que <b>{l.proveedor}</b> cotiza este concepto: no hay con qué comparar.</> });
  }
  // ¿Hay otro proveedor que lo haya cotizado más barato en los últimos 6 meses?
  if (c.otroMasBarato && c.unitario) {
    const o = c.otroMasBarato;
    const n = Math.round(o.difPct);
    frases.push({
      tono: "info",
      texto: (
        <>
          De otros proveedores, el más barato fue <b>{o.proveedor}</b>: <b>{pesos(o.valor)} {unidad}</b> ({fecha(o.fecha)},{" "}
          <LinkPpto id={o.presupuestoId} codigo={o.codigo} />)
          {n > 0 ? (
            <> → {l.proveedor ? <b>{l.proveedor}</b> : "esta cotización"} está <Diferencia pct={o.difPct} />.</>
          ) : (
            <> → {l.proveedor ? <b>{l.proveedor}</b> : "esta cotización"} sigue siendo la más conveniente.</>
          )}
        </>
      ),
    });
  }

  // 2) Precio al cliente: ¿mantiene el markup del último presupuesto enviado con este mismo ítem?
  const a = c.anterior;
  if (a) {
    const ppto = <><LinkPpto id={a.presupuestoId} codigo={a.codigo} /> ({fecha(a.fecha)})</>;
    if (a.mismoCosto && markup === a.markup) {
      const enVezDelTramo = params.markupTramo != null && params.markupTramo !== a.markup;
      frases.push({
        tono: "ok",
        texto: (
          <>
            ✓ Mismo ítem, proveedor, medidas y costo que en {ppto}: se usa el mismo markup <b>× {decimal(a.markup)}</b>
            {enVezDelTramo && <> (en vez del × {decimal(params.markupTramo!)} del tramo)</>}, así que <b>el cliente ve el mismo precio</b>.
          </>
        ),
      });
    } else if (a.mismoCosto) {
      frases.push({
        tono: "alerta",
        texto: (
          <>
            Ojo: en {ppto} este mismo ítem, con el mismo costo, se cotizó con <b>× {decimal(a.markup)}</b>. Acá queda con <b>× {decimal(markup)}</b>,
            así que <b>el cliente va a ver otro precio</b>.
          </>
        ),
      });
    } else {
      const actual = l.cotizacion_total == null ? null : l.cotizacion_total / (l.cantidad && l.cantidad > 0 ? l.cantidad : 1);
      frases.push({
        tono: "info",
        texto: (
          <>
            En {ppto} este ítem costaba <b>{pesos(a.costoPieza)} por pieza</b>
            {actual != null && <> y ahora cuesta <b>{pesos(actual)}</b></>}. Como cambió el costo, se usa el markup normal.
          </>
        ),
      });
    }
  }

  if (!frases.length) return null;
  // Todas las frases con el mismo fondo gris; lo que hay que mirar se marca con el color del porcentaje y con ⚠.
  return (
    <tr>
      <td colSpan={columnas} className="px-2 pb-3 pt-0 pl-8">
        <ul className="sticky left-0 flex w-fit max-w-[min(100%,900px)] flex-col gap-1 text-xs">
          {frases.map((f, i) => (
            <li key={i} className="rounded bg-zinc-100 px-2 py-1 text-zinc-700">
              {f.tono === "alerta" && <span aria-hidden className="mr-1 text-amber-600">⚠</span>}
              {f.texto}
            </li>
          ))}
        </ul>
      </td>
    </tr>
  );
}

/**
 * Tabla de un rubro que se cotiza por medida (Trade): base × altura, piezas y cotización total del proveedor.
 * Calcula m² y $/m² (o $/pieza) y debajo de cada línea explica en palabras cómo se compara con otras cotizaciones.
 */
export function TablaMedidas({
  lineas,
  calc,
  comparaciones,
  params,
  congelado,
  listaId,
  listaDe,
  proveedores,
  setLinea,
  quitar,
  cambiarConcepto,
  filaDnd,
  arrastre,
  conMedidas = true,
  corregirProveedor,
}: {
  lineas: LineaInput[];
  calc: (Resultado & { markup: number })[];
  comparaciones: Comparacion[];
  params: Parametros;
  congelado: boolean;
  listaId: string;
  /** Lista de conceptos de la línea (los de su proveedor, si tiene). */
  listaDe?: (l: { proveedor?: string | null }) => string;
  /** Proveedores del rubro y, aparte, los que no tienen rubro asignado. */
  proveedores: { delRubro: string[]; sinAsignar: string[] };
  setLinea: (id: string, c: Partial<LineaInput>) => void;
  quitar: (id: string) => void;
  cambiarConcepto: (l: LineaInput, texto: string) => void;
  /** Props de arrastre de cada fila y el arrastre del editor (para la manija). */
  filaDnd: (id: string) => Record<string, unknown> & { className: string };
  arrastre?: Arrastre;
  /** Aprobado: el proveedor se puede cambiar igual (el resto de la línea queda bloqueado). */
  corregirProveedor?: (l: LineaInput, proveedor: string | null) => void;
  /** false = por unidad (Merchandising): sin base, altura, m² ni costo por m². */
  conMedidas?: boolean;
}) {
  // Se puede cargar el costo unitario o el total: se guarda el total. Al cambiar las piezas se mantiene el
  // costo unitario y se recalcula el total (2 piezas = el doble). Para otro total, se escribe el total después.
  const piezasDe = (l: LineaInput) => (l.cantidad && l.cantidad > 0 ? l.cantidad : 1);
  const unitario = (l: LineaInput) => (l.cotizacion_total == null ? null : Math.round((l.cotizacion_total / piezasDe(l)) * 100) / 100);
  function cambiarUnitario(l: LineaInput, v: number | null) {
    setLinea(l.id, { cotizacion_total: v == null ? null : Math.round(v * piezasDe(l) * 100) / 100 });
  }
  function cambiarTotal(l: LineaInput, v: number | null) {
    setLinea(l.id, { cotizacion_total: v });
  }
  function cambiarPiezas(l: LineaInput, v: number | null) {
    const u = unitario(l);
    const piezas = v && v > 0 ? v : 1;
    setLinea(l.id, u != null ? { cantidad: v, cotizacion_total: Math.round(u * piezas * 100) / 100 } : { cantidad: v });
  }

  return (
    // Anchos fijos para los números; concepto y observaciones se reparten el resto: entra sin barra al costado.
    // Los m² van debajo del costo por m² y la venta unitaria debajo de la total.
    <table className={`tabla-liviana w-full table-fixed ${conMedidas ? "min-w-[1040px]" : "min-w-[900px]"}`}>
      <thead>
        <tr>
          {/* Quitar y arrastrar: solo si se puede editar (aprobado no deja el hueco en blanco). */}
          {!congelado && <th className="w-11" />}
          <th className="th w-32">Proveedor</th>
          <th className="th">Concepto</th>
          <th className="th">Observaciones</th>
          {conMedidas && <th className="th w-16">Base (cm)</th>}
          {conMedidas && <th className="th w-16">Altura (cm)</th>}
          <th className="th w-14">{conMedidas ? "Piezas" : "Cant."}</th>
          <th className="th w-32">Costo unitario</th>
          <th className="th w-32">Costo total</th>
          {conMedidas && <th className="th w-28 text-right">Costo por m²</th>}
          <th className="th w-16">Markup</th>
          <th className="th w-28 text-right">Venta</th>
        </tr>
      </thead>
      <tbody>
        {lineas.map((l, i) => {
          const r = calc[i];
          const c = comparaciones[i];
          const m2 = metros2(medidaDe(l));
          const enLista = !!l.proveedor && [...proveedores.delRubro, ...proveedores.sinAsignar].includes(l.proveedor);
          const mantieneAnterior = !!c.anterior?.mismoCosto && r.markup === c.anterior.markup;
          const { className: dndClase, ...dnd } = filaDnd(l.id);
          return (
            <Fragment key={l.id}>
              <tr {...dnd} className={`${!l.proveedor ? "bg-amber-50/60" : ""} ${dndClase}`}>
                {!congelado && (
                  <td className="td w-12 whitespace-nowrap pr-0">
                    <AccionesLinea arrastre={arrastre} id={l.id} onQuitar={() => quitar(l.id)} />
                  </td>
                )}
                <td className="td">
                  {corregirProveedor ? (
                    <ProveedorAprobado valor={l.proveedor ?? null} delRubro={proveedores.delRubro} sinAsignar={proveedores.sinAsignar} className="input" onElegir={(v) => corregirProveedor(l, v)} />
                  ) : (
                  <SelectorBuscable
                    etiqueta="Proveedor"
                    valor={l.proveedor ?? null}
                    placeholder="— Elegir —"
                    opciones={[
                      ...(l.proveedor && !enLista ? [{ valor: l.proveedor, texto: l.proveedor }] : []),
                      ...proveedores.delRubro.map((x) => ({ valor: x, texto: x, grupo: proveedores.sinAsignar.length && proveedores.delRubro.length ? "Del rubro" : undefined })),
                      ...proveedores.sinAsignar.map((x) => ({ valor: x, texto: x, grupo: proveedores.delRubro.length ? "Otros" : undefined })),
                    ]}
                    onCambio={(v) => setLinea(l.id, { proveedor: v || null })}
                  />
                  )}
                </td>
                <td className="td">
                  <input className="input" title={l.concepto || undefined} list={listaDe ? listaDe(l) : listaId} value={l.concepto} aria-label="Concepto" placeholder="Elegí o escribí" onChange={(e) => cambiarConcepto(l, e.target.value)} />
                </td>
                <td className="td"><CampoComentario etiqueta="Observaciones" className="input" valor={l.observaciones ?? ""} onCambio={(v) => setLinea(l.id, { observaciones: v })} /></td>
                {conMedidas && <td className="td"><CampoNumero valor={aCm(l.base)} etiqueta="Base (cm)" placeholder="—" className="input" onCambio={(v) => setLinea(l.id, { base: aMetros(v) })} /></td>}
                {conMedidas && <td className="td"><CampoNumero valor={aCm(l.altura)} etiqueta="Altura (cm)" placeholder="—" className="input" onCambio={(v) => setLinea(l.id, { altura: aMetros(v) })} /></td>}
                <td className="td"><CampoNumero valor={l.cantidad} etiqueta="Piezas" className="input" onCambio={(v) => cambiarPiezas(l, v)} /></td>
                <td className="td"><CampoPesos valor={unitario(l)} etiqueta="Costo unitario" placeholder={conMedidas ? "Por pieza" : "Por unidad"} className="input" onCambio={(v) => cambiarUnitario(l, v)} /></td>
                <td className="td"><CampoPesos valor={l.cotizacion_total ?? null} etiqueta="Cotización total" placeholder="A cotizar" className="input" onCambio={(v) => cambiarTotal(l, v)} /></td>
                {conMedidas && (
                  <td className="td whitespace-nowrap text-right font-semibold tabular-nums">
                    {c.unitario ? <>{pesos(c.unitario.valor)}{c.unitario.por === "pieza" && <span className="block text-xs font-normal text-zinc-500">por unidad (sin medidas)</span>}</> : "—"}
                    {!!m2 && <span className="block text-xs font-normal text-zinc-500">{decimal(m2)} m²</span>}
                  </td>
                )}
                <td className="td">
                  <CampoNumero
                    valor={l.markup}
                    etiqueta="Markup (override)"
                    className={`input ${mantieneAnterior && l.markup != null ? "border-emerald-500 bg-emerald-50" : ""}`}
                    placeholder={decimal(params.markupTramo ?? l.markup_concepto ?? params.markupDefault)}
                    onCambio={(v) => setLinea(l.id, { markup: v })}
                  />
                </td>
                {/* Precio de venta total y, debajo, por pieza (lo que se le cotiza al cliente). */}
                <td className="td whitespace-nowrap text-right font-semibold tabular-nums text-emerald-700">
                  {pesos(r.venta)}
                  {r.venta > 0 && piezasDe(l) > 1 && <span className="block text-xs font-normal">{pesos(Math.round((r.venta / piezasDe(l)) * 100) / 100)} c/u</span>}
                </td>
              </tr>
              <Comparaciones l={l} c={c} markup={r.markup} params={params} columnas={(conMedidas ? 12 : 9) - (congelado ? 1 : 0)} />
            </Fragment>
          );
        })}
      </tbody>
    </table>
  );
}
