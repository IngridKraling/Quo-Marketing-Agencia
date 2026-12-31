"use client";

import { SelectorBuscable } from "@/components/selector-buscable";
import { buscarSoporte, descripcionSoporte } from "@/lib/medios-proveedor";
import Link from "next/link";
import { useMemo, useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import {
  aprobarPresupuesto,
  aprobarVersion,
  corregirProveedores,
  desaprobarPresupuesto,
  duplicarPresupuesto,
  eliminarPresupuesto,
  guardarFechaCertificacion,
  cambiarEstado,
  crearNuevaVersion,
  guardarPresupuesto,
  guardarLineaEnCatalogo,
  type LineaInput,
  type PresupuestoInput,
} from "@/app/actions";
import {
  ETIQUETA_ESTADO,
  calcularLinea,
  conTramo,
  COLOR_EJECUCION,
  COLOR_ESTADO,
  ETAPAS_EJECUCION,
  ETIQUETA_EJECUCION,
  estaCongelado,
  estadoComercial,
  opcionesComerciales,
  paramsDeArea,
  resumenPresupuesto,
  type Estado,
  type ModoRubro,
} from "@/lib/presupuesto-calc";
import type { Catalogo } from "@/lib/servicios/datos";
import { conceptosParaArea, opcionesMarca as marcasDelCliente, proveedoresParaRubro, rubrosParaArea } from "@/lib/opciones";
import { decimal, DIAS_SIN_RESPUESTA, diasEntre, fecha, pesos, porcentaje, PRIMER_DIA, textoDias } from "@/lib/formato";
import { CampoNumero } from "@/components/campo-numero";
import { CampoPesos } from "@/components/campo-pesos";
import { aLinea, agruparPorRubro, arrastrarLinea, arrastrarRubro, lineaDesdeConcepto, ordenDeRubros, usaHoras } from "@/lib/lineas";
import { comparar, type Comparacion, type Referencia } from "@/lib/medidas";
import { TablaMedidas, medidaDe } from "@/components/lineas-medida";
import { AccionesLinea, useArrastre, type Arrastre } from "@/components/flechas-linea";
import { useBorradorLocal } from "@/components/borrador-local";
import { ArmadoRapido } from "@/components/armado-rapido";
import type { LineaHistorial } from "@/lib/propuesta";
import { CambiarNombre } from "@/components/cambiar-nombre";
import { ProveedorAprobado } from "@/components/proveedor-aprobado";
import { CampoComentario } from "@/components/campo-comentario";
import { OrdenPublicidad, ResumenOrden, descargarExcelOrden } from "@/components/orden-publicidad";
import { ORDEN_VACIA, lineaDeOrden, type Orden } from "@/lib/orden-publicidad";

const UNIDADES = ["Hora", "Unidad", "Día", "Jornada", "Servicio"];

const lineaVacia = (rubroId: string | null): LineaInput => ({
  id: crypto.randomUUID(),
  rubro_id: rubroId,
  concepto_id: null,
  concepto: "",
  observaciones: null,
  origen: "proveedor",
  proveedor: null,
  unidad: null,
  precio_unitario: null,
  cantidad: 1,
  horas: null,
  dias: null,
  markup: null,
  markup_concepto: null,
  base: null,
  altura: null,
  cotizacion_total: null,
  markup_ref_presupuesto_id: null,
});

/**
 * Líneas por medida: si hay un presupuesto enviado con el mismo concepto, proveedor, medidas y costo,
 * se mantiene su markup (para no cambiarle el precio al cliente). Si después cambia algo, se vuelve al
 * markup normal. Un markup escrito a mano nunca se pisa.
 */
function aplicarMarkupAnterior(
  l: LineaInput,
  cambios: Partial<LineaInput>,
  presupuestoId: string | null,
  porMedida: Set<string>,
  referencias: Referencia[],
  hoy: string,
): LineaInput {
  const next = { ...l, ...cambios };
  if (!next.rubro_id || !porMedida.has(next.rubro_id)) return next;
  if ("markup" in cambios) return { ...next, markup_ref_presupuesto_id: null };
  const anterior = comparar(medidaDe(next), referencias, presupuestoId, hoy).anterior;
  const automatico = next.markup == null || !!next.markup_ref_presupuesto_id;
  if (anterior?.mismoCosto && automatico) return { ...next, markup: anterior.markup, markup_ref_presupuesto_id: anterior.presupuestoId };
  if (next.markup_ref_presupuesto_id) return { ...next, markup: null, markup_ref_presupuesto_id: null };
  return next;
}

type Props = {
  cat: Catalogo;
  inicial: PresupuestoInput;
  estado: Estado;
  version: number;
  codigo: string | null;
  /** Versiones aprobadas de este presupuesto (para verlas desde el resumen). */
  /** estado: "enviado", "borrador" (guardada al aprobar otra) o "aprobado". */
  versiones?: { version: number; aprobadoAt: string; venta: number | null; estado: string }[];
  /** Líneas por medida de otros presupuestos, para comparar $/m² y respetar markups ya enviados. */
  referencias: Referencia[];
  /** Líneas de presupuestos anteriores, para proponer lo que suelen llevar. */
  historial?: LineaHistorial[];
  hoy: string;
  /** Nombre (o email) del usuario que creó el presupuesto. */
  elaboradoPor?: string | null;
  /** Trade: fecha de certificación (se carga con el presupuesto aprobado). */
  fechaCertificacion?: string | null;
  /** Trade: markup del tramo fijado en la versión 1 (null = se calcula por el costo total). */
  markupTramoFijo?: number | null;
  /** Última modificación guardada (para saber si los cambios sin guardar del navegador son de esta versión). */
  actualizado?: string | null;
  /** Recuadro de agregados (pedidos extra del cliente), en la columna de la derecha. */
  agregados?: React.ReactNode;
  /** Aprobado: lo que ya se cargó de costo real (facturas de compra y lo cargado a mano). null = no se muestra. */
  costoRealCargado?: number | null;
  /** Original + agregados sin contar este presupuesto (que se suma en vivo), para el recuadro "Todo el proyecto". */
  proyecto?: { costo: number; venta: number; contribucion: number; agregados: number } | null;
};

export function EditorPresupuesto({ cat, inicial, estado, version, codigo, versiones = [], referencias, historial = [], hoy, elaboradoPor, fechaCertificacion = null, actualizado = null, markupTramoFijo = null, agregados, proyecto = null, costoRealCargado = null }: Props) {
  // Un presupuesto nuevo siempre arranca con ids de línea nuevos: si se reutilizaran (por ejemplo, porque la
  // página quedó en memoria), al guardar se moverían las líneas de otro presupuesto con esos mismos ids.
  // Además, en las líneas por medida se aplica desde el arranque la regla de "mismo costo → mismo markup".
  const [arranque] = useState<PresupuestoInput>(() => {
    const lineas = inicial.id ? inicial.lineas : inicial.lineas.map((l) => ({ ...l, id: crypto.randomUUID() }));
    if (estaCongelado(estado)) return { ...inicial, lineas };
    const medida = new Set(cat.rubros.filter((r) => r.porMedida).map((r) => r.id));
    return { ...inicial, lineas: lineas.map((l) => aplicarMarkupAnterior(l, {}, inicial.id ?? null, medida, referencias, hoy)) };
  });
  const [p, setP] = useState(arranque);
  const [mensaje, setMensaje] = useState<{ ok: boolean; texto: string } | null>(null);
  const [pendiente, startTransition] = useTransition();
  const router = useRouter();
  const congelado = estaCongelado(estado);
  // Cambios sin guardar: quedan en este navegador si se sale (ej. a Conceptos) y se recuperan al volver.
  const borrador = useBorradorLocal({
    clave: `quo-borrador:${inicial.id ?? "nuevo"}`,
    base: actualizado,
    activo: !congelado,
    inicial: arranque,
    actual: p,
    aplicar: setP,
  });
  // Parámetros del área del presupuesto, con el markup por tramo resuelto según el costo total (Trade).
  const ventaFija = new Set(cat.rubros.filter((r) => r.modo === "venta").map((r) => r.id));
  const aLineaV = (l: Parameters<typeof aLinea>[0]) => ({ ...aLinea(l), ventaFija: !!l.rubro_id && ventaFija.has(l.rubro_id) });
  const params = conTramo(p.lineas.map(aLineaV), paramsDeArea(cat.parametros, cat.tramos, p.area_id, markupTramoFijo));

  const conceptoPorNombre = useMemo(() => new Map(cat.conceptos.map((c) => [c.nombre.toLowerCase(), c])), [cat.conceptos]);
  const conceptoPorId = useMemo(() => new Map(cat.conceptos.map((c) => [c.id, c])), [cat.conceptos]);

  const set = <K extends keyof PresupuestoInput>(k: K, v: PresupuestoInput[K]) => setP((prev) => ({ ...prev, [k]: v }));
  const porMedida = useMemo(() => new Set(cat.rubros.filter((r) => r.porMedida).map((r) => r.id)), [cat.rubros]);

  const conMarkupAnterior = (l: LineaInput, cambios: Partial<LineaInput>, presupuestoId: string | null) =>
    aplicarMarkupAnterior(l, cambios, presupuestoId, porMedida, referencias, hoy);
  const setLinea = (id: string, cambios: Partial<LineaInput>) =>
    setP((prev) => ({ ...prev, lineas: prev.lineas.map((l) => (l.id === id ? conMarkupAnterior(l, cambios, prev.id ?? null) : l)) }));
  const agregar = (l: LineaInput) => setP((prev) => ({ ...prev, lineas: [...prev.lineas, l] }));
  const quitar = (id: string) => setP((prev) => ({ ...prev, lineas: prev.lineas.filter((l) => l.id !== id) }));

  /** Al escribir un concepto que existe en el catálogo, se completan sus datos (como en el Excel). */
  function cambiarConcepto(l: LineaInput, texto: string) {
    // Si dos proveedores tienen un concepto con el mismo nombre, gana el del proveedor ya elegido en la línea.
    const nombre = texto.trim().toLowerCase();
    const prov = (l.proveedor ?? "").trim().toLowerCase();
    const c =
      (prov && cat.conceptos.find((x) => x.nombre.toLowerCase() === nombre && (x.proveedor ?? "").trim().toLowerCase() === prov)) ||
      conceptoPorNombre.get(nombre);
    if (c && c.id !== l.concepto_id) {
      const base = lineaDesdeConcepto(c, l.cantidad);
      // Elegir el concepto completa el proveedor (el del Catálogo); si el concepto no tiene, queda el que ya estaba.
      setLinea(l.id, { ...base, id: l.id, observaciones: l.observaciones, markup: l.markup, proveedor: base.proveedor || l.proveedor });
    } else if (!c && l.concepto_id) {
      setLinea(l.id, { concepto: texto, concepto_id: null, markup_concepto: null });
    } else {
      setLinea(l.id, { concepto: texto });
    }
  }

  // Líneas cuyo precio o markup difiere del que tiene hoy el concepto en Conceptos.
  const desactualizadas = p.lineas.filter((l) => {
    const c = l.concepto_id ? conceptoPorId.get(l.concepto_id) : undefined;
    return !!c && ((c.tarifa != null && c.tarifa !== l.precio_unitario) || c.markup !== l.markup_concepto);
  }).length;

  function actualizarPrecios() {
    setP((prev) => ({
      ...prev,
      lineas: prev.lineas.map((l) => {
        const c = l.concepto_id ? conceptoPorId.get(l.concepto_id) : undefined;
        return c ? { ...l, precio_unitario: c.tarifa ?? l.precio_unitario, markup_concepto: c.markup } : l;
      }),
    }));
    setMensaje({ ok: true, texto: "Precios y markups actualizados desde Conceptos. Guardá para confirmar." });
  }

  // Marcas del cliente elegido. Si el valor guardado ya no está en la lista (dato viejo o marca desactivada), se agrega para no perderlo.
  // "OTROS" va siempre al final.
  const marcas = marcasDelCliente(cat.marcas, p.cliente_id);
  const opcionesMarca = marcas;
  // Solo los clientes de la agencia: los que tienen código (el que va en el ID, ej. BTL-CCU-001). Los demás de Sigma
  // son del otro negocio; si falta uno, se le pone código en Catálogo → Clientes.
  const clientesAgencia = cat.clientes.filter((c) => c.codigo || c.id === p.cliente_id).map((c) => ({ valor: c.id, texto: c.nombre }));
  const opcionesResponsable = p.responsable && !cat.responsables.includes(p.responsable) ? [p.responsable, ...cat.responsables] : cat.responsables;

  // Presupuesto nuevo: al elegir el área se cargan sus conceptos "por defecto" (Conceptos → Por defecto en).
  // Si se cambia de área, se sacan los de la anterior que no se tocaron y se cargan los de la nueva.
  const [porDefecto, setPorDefecto] = useState<LineaInput[]>([]);
  // Uno nuevo arranca con el formulario abierto; uno guardado, con los datos en una línea.
  const [verDatos, setVerDatos] = useState(!inicial.id);
  function cambiarArea(areaId: string | null) {
    const sinTocar = (l: LineaInput) => porDefecto.some((d) => d.id === l.id && JSON.stringify(d) === JSON.stringify(l));
    const quedan = p.lineas.filter((l) => !sinTocar(l));
    const orden = new Map(cat.rubros.map((r, i) => [r.id, i]));
    const rubrosDelArea = new Set(rubrosParaArea(cat.rubros, areaId).map((r) => r.id));
    const nuevas = areaId
      ? conceptosParaArea(cat.conceptos, areaId)
          .filter((c) => c.por_defecto_areas.includes(areaId) && rubrosDelArea.has(c.rubro_id) && !quedan.some((l) => l.concepto_id === c.id))
          .sort((a, b) => (orden.get(a.rubro_id) ?? 999) - (orden.get(b.rubro_id) ?? 999))
          .map((c) => lineaDesdeConcepto(c, c.cantidad_def ?? 0))
      : [];
    setPorDefecto(nuevas);
    setP((prev) => ({ ...prev, area_id: areaId, lineas: agruparPorRubro([...nuevas, ...quedan]) }));
  }

  function cambiarCliente(clienteId: string | null) {
    setP((prev) => {
      // Si la marca elegida no es del cliente nuevo, se limpia.
      const marca = prev.marca && !marcasDelCliente(cat.marcas, clienteId).includes(prev.marca) ? null : prev.marca;
      return { ...prev, cliente_id: clienteId, marca };
    });
  }

  // Secciones: rubros en el orden del presupuesto (se cambia con las flechas); al final, las líneas sin rubro.
  const rubroPorId = new Map(cat.rubros.map((r) => [r.id, r]));
  const rubrosConLineas = ordenDeRubros(p.lineas)
    .map((id) => (id ? rubroPorId.get(id) : undefined))
    .filter((r): r is (typeof cat.rubros)[number] => !!r);
  // El resumen por rubro respeta ese mismo orden.
  const rubrosOrdenados = [...rubrosConLineas, ...cat.rubros.filter((r) => !rubrosConLineas.includes(r))];
  const resumen = resumenPresupuesto(p.lineas.map(aLineaV), rubrosOrdenados, params);
  const ordenes = p.lineas.filter((l) => l.orden_publicidad);
  // Proveedor de la orden: el de todas sus emisoras ("" = ninguno todavía, null = hay distintos).
  const provsOrden = [...new Set(ordenes.flatMap((l) => l.orden_publicidad!.medios.map((m) => (m.proveedor ?? "").trim())).filter(Boolean))];
  const proveedorOrden = provsOrden.length === 0 ? "" : provsOrden.length === 1 ? provsOrden[0] : null;
  const nombresProv = [...new Set(cat.proveedores.map((x) => x.nombre.trim()).filter(Boolean))].sort((a, b) => a.localeCompare(b, "es"));
  if (proveedorOrden && !nombresProv.includes(proveedorOrden)) nombresProv.unshift(proveedorOrden);
  const opcionesProveedorOrden = nombresProv.map((n) => ({ valor: n, texto: n }));
  const ponerProveedorOrden = (proveedor: string) =>
    setP((prev) => ({
      ...prev,
      lineas: prev.lineas.map((l) =>
        l.orden_publicidad ? { ...l, proveedor, orden_publicidad: { ...l.orden_publicidad, medios: l.orden_publicidad.medios.map((m) => ({ ...m, proveedor })) } } : l,
      ),
    }));
  // Presupuesto que es solo una orden de publicidad (las demás líneas, si hay, están vacías): el Resumen toma el
  // formato del de la orden, sin markup por tramo ni resumen por rubro.
  const soloOrdenes = ordenes.length > 0 && p.lineas.every((l) => l.orden_publicidad || (!l.concepto.trim() && l.precio_unitario == null && l.cotizacion_total == null));
  // La primera orden toma la campaña (= nombre del proyecto) y las fechas de arriba.
  const principal = ordenes[0];
  const cambiarPrincipal = (c: Partial<Orden>) => {
    if (!principal) return;
    const nueva = { ...principal.orden_publicidad!, ...c };
    setLinea(principal.id, { ...lineaDeOrden(nueva, params.markupTramo ?? params.markupDefault), orden_publicidad: nueva });
  };
  // Arrastrar y soltar rubros (con sus líneas) y líneas dentro de su rubro.
  const arrastre = useArrastre((tipo, id, destino) =>
    setP((prev) => ({ ...prev, lineas: tipo === "rubro" ? arrastrarRubro(prev.lineas, id, destino) : arrastrarLinea(prev.lineas, id, destino) })),
  );
  const sinRubro = p.lineas.filter((l) => !l.rubro_id || !cat.rubros.some((r) => r.id === l.rubro_id));
  const rubrosLibres = rubrosParaArea(cat.rubros, p.area_id).filter((r) => !p.lineas.some((l) => l.rubro_id === r.id));

  function ejecutar(accion: () => Promise<{ ok: boolean; mensaje: string; id?: string } | null>, alTerminar?: (id?: string) => void) {
    startTransition(async () => {
      const r = await accion();
      setMensaje(r ? { ok: r.ok, texto: r.mensaje } : null);
      if (r?.ok) {
        if (alTerminar) alTerminar(r.id);
        else router.refresh();
      }
    });
  }

  // Se guarda en el orden en que se ve (rubros y líneas como se acomodaron con las flechas).
  const ordenarLineas = () => agruparPorRubro(p.lineas);

  /** Una línea escrita a mano se guarda en el Catálogo (con su proveedor y precio) y queda vinculada. */
  const guardarEnCatalogo = (l: LineaInput) =>
    ejecutar(
      () => guardarLineaEnCatalogo({ rubro_id: l.rubro_id, nombre: l.concepto, unidad: l.unidad, origen: l.origen, tarifa: l.precio_unitario, proveedor: l.proveedor, markup: l.markup_concepto }),
      (id) => {
        if (id) setLinea(l.id, { concepto_id: id });
        router.refresh();
      },
    );

  /** Aprobado: cambia el proveedor de una línea (se ve al instante y se guarda), sin tocar nada más. */
  const corregirProveedor = (l: LineaInput, proveedor: string | null) => {
    setP((prev) => ({ ...prev, lineas: prev.lineas.map((x) => (x.id === l.id ? { ...x, proveedor } : x)) }));
    ejecutar(() => corregirProveedores(p.id!, [{ id: l.id, proveedor, observaciones: l.observaciones ?? null }]));
  };

  /** Guarda y lo pasa a Enviado en un solo paso (guarda la fecha de envío). */
  const guardarYEnviar = () =>
    ejecutar(
      async () => {
        const g = await guardarPresupuesto({ ...p, lineas: ordenarLineas() });
        if (!g?.ok || !g.id) return g;
        const r = await cambiarEstado(g.id, "enviado");
        return r?.ok ? { ok: true, mensaje: "Guardado y marcado como Enviado", id: g.id } : r;
      },
      () => {
        borrador.limpiar();
        router.push("/presupuestos");
      },
    );

  const guardar = () =>
    ejecutar(
      () => guardarPresupuesto({ ...p, lineas: ordenarLineas() }),
      // Al guardar se vuelve al listado de presupuestos.
      () => {
        borrador.limpiar();
        router.push("/presupuestos");
      },
    );

  const aprobar = () =>
    ejecutar(async () => {
      const g = await guardarPresupuesto({ ...p, lineas: ordenarLineas() });
      if (!g?.ok || !p.id) return g;
      return aprobarPresupuesto(p.id);
    }, () => {
      borrador.limpiar();
      router.refresh();
    });

  // "Aprobado" se hace con el botón "Aprobar y congelar" (guarda antes de aprobar).
  // Estado comercial y, si está aprobado, etapa de ejecución. "Aprobado" se hace con el botón (guarda y valida).
  const comercial = estadoComercial(estado);
  const opcionesEstado = opcionesComerciales(estado).filter((e) => e !== "aprobado" || congelado);
  // "01/12 a las 11:52" (hora de Argentina).
  const hora = (ms: number) => {
    const d = new Date(ms);
    const tz = { timeZone: "America/Argentina/Buenos_Aires" } as const;
    const dia = d.toLocaleDateString("es-AR", { ...tz, day: "2-digit", month: "2-digit" });
    const hs = d.toLocaleTimeString("es-AR", { ...tz, hour: "2-digit", minute: "2-digit", hour12: false });
    return `${dia} a las ${hs}`;
  };

  return (
    <div className="space-y-4">
      {borrador.aviso?.tipo === "recuperado" && (
        <div className="flex flex-wrap items-center gap-3 rounded-md border border-amber-200 bg-amber-50 px-3 py-2 text-sm text-amber-900" role="status">
          <span>
            Recuperamos los cambios <b>sin guardar</b> del {hora(borrador.aviso.guardadoEn)}. Acordate de tocar <b>Guardar borrador</b>.
          </span>
          <button
            type="button"
            className="underline hover:text-amber-950"
            onClick={() => window.confirm("¿Descartar los cambios sin guardar y volver a lo último guardado?") && borrador.descartar()}
          >
            {p.id ? "Descartar cambios" : "Descartar y empezar de cero"}
          </button>
        </div>
      )}
      {borrador.aviso?.tipo === "pregunta" && (
        <div className="flex flex-wrap items-center gap-3 rounded-md border border-amber-200 bg-amber-50 px-3 py-2 text-sm text-amber-900" role="status">
          <span>Hay cambios sin guardar del {hora(borrador.aviso.guardadoEn)}, de antes de la última vez que se guardó este presupuesto.</span>
          <button type="button" className="btn-sec" onClick={borrador.recuperar}>Recuperarlos</button>
          <button type="button" className="underline" onClick={borrador.descartar}>Descartarlos</button>
        </div>
      )}
      {congelado && (
        <p className="w-fit rounded-lg bg-amber-50 px-3 py-1.5 text-sm text-amber-900">
          <span title="El proveedor se puede cambiar tocándolo en la línea. Para cambiar precios o líneas, en Estado elegí Desaprobar (si todavía no tiene FC).">
            🔒 Versión {version} aprobada · solo lectura <span className="cursor-help text-amber-700 underline decoration-dotted">¿cómo la cambio?</span>
          </span>
        </p>
      )}

      <datalist id="lista-unidades">{UNIDADES.map((x) => <option key={x} value={x} />)}</datalist>
      <div className="grid gap-4 2xl:grid-cols-[1fr_272px]">
        <div className="min-w-0 space-y-4">
          {/* Datos de arriba: en uno ya guardado se ven en una línea corta; «Editar datos» abre el formulario. */}
          {!verDatos && (
            <div className="card flex flex-wrap items-center gap-x-2 gap-y-1.5 py-3 text-sm">
              {[
                cat.clientes.find((c) => c.id === p.cliente_id)?.nombre,
                p.marca,
                cat.areas.find((a) => a.id === p.area_id)?.nombre,
                p.fecha_evento ? `📅 ${fecha(p.fecha_evento)}${p.fecha_evento_hasta && p.fecha_evento_hasta !== p.fecha_evento ? ` a ${fecha(p.fecha_evento_hasta)}` : ""}` : null,
                p.lugar ? `📍 ${p.lugar}` : null,
                p.responsable ? `Resp. ${p.responsable}` : null,
              ]
                .filter(Boolean)
                .map((x, i) => (
                  <span key={i} className={`rounded-full px-2.5 py-0.5 ${i === 0 ? "bg-quo-50 font-semibold text-quo-700" : "bg-zinc-100 text-zinc-700"}`}>{x}</span>
                ))}
              <span className="text-xs text-zinc-400">
                {codigo} · v{version}
                {elaboradoPor ? ` · elaboró ${elaboradoPor}` : ""}
              </span>
              <button type="button" className="ml-auto text-sm text-quo-600 hover:underline" onClick={() => setVerDatos(true)}>
                {congelado ? "Ver todos los datos" : "✎ Editar datos"}
              </button>
            </div>
          )}
          {/* Aprobado: todo bloqueado menos el nombre, que se puede cambiar con su propio Guardar. */}
          {verDatos && (
          <fieldset className="card grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
            <label className="text-sm">Cliente
              <div className="mt-1">
                <SelectorBuscable
                  etiqueta="Cliente"
                  placeholder="Escribí para buscar"
                  valor={p.cliente_id ?? null}
                  disabled={!!p.id}
                  opciones={clientesAgencia}
                  onCambio={cambiarCliente}
                />
              </div>
            </label>
            <label className="text-sm">Marca / cliente real
              {/* Se elige de las marcas del cliente o se escribe a mano (si el cliente no tiene, o es otra). */}
              <input
                className="input mt-1"
                list="lista-marcas-cliente"
                value={p.marca ?? ""}
                onChange={(e) => set("marca", e.target.value.trimStart() || null)}
                onBlur={(e) => set("marca", e.target.value.trim() || null)}
                disabled={congelado || !p.cliente_id}
                placeholder={!p.cliente_id ? "— Elegí primero el cliente —" : opcionesMarca.length ? "Elegí o escribí la marca" : "Escribí la marca"}
              />
              <datalist id="lista-marcas-cliente">{opcionesMarca.map((m) => <option key={m} value={m} />)}</datalist>
            </label>
            <label className="text-sm">Área
              <div className="mt-1">
                <SelectorBuscable etiqueta="Área" valor={p.area_id ?? null} disabled={!!p.id} opciones={cat.areas.map((a) => ({ valor: a.id, texto: a.nombre }))} onCambio={(v) => cambiarArea(v || null)} />
              </div>
            </label>
            {congelado && p.id ? (
              <div className="text-sm sm:col-span-2">
                {principal ? "Proyecto / campaña" : "Proyecto / evento"}
                <CambiarNombre id={p.id} codigo={codigo} titulo={p.titulo} como="campo" />
              </div>
            ) : (
              <label className="text-sm sm:col-span-2">{principal ? "Proyecto / campaña" : "Proyecto / evento"}
                <input
                  className="input mt-1"
                  value={p.titulo}
                  onChange={(e) => {
                    set("titulo", e.target.value);
                    cambiarPrincipal({ campana: e.target.value });
                  }}
                  placeholder={principal ? "Ej. Septiembre / Oct 2026" : "Ej. Festival del Limón"}
                />
                {principal && <span className="mt-1 block text-xs text-zinc-500">Es también el nombre de la campaña en los Excel de la orden.</span>}
              </label>
            )}
            <label className="text-sm">Fecha de elaboración
              <input type="date" min={PRIMER_DIA} required disabled={congelado} className="input mt-1" value={p.fecha_elaboracion} onChange={(e) => set("fecha_elaboracion", e.target.value)} />
            </label>
            {/* Trade (y las áreas sin "Lleva fecha de evento") no son eventos. */}
            {principal ? (
              <div className="text-sm">Campaña
                <div className="mt-1 flex items-center gap-2">
                  <input
                    type="date"
                    min={PRIMER_DIA}
                    disabled={congelado}
                    aria-label="Campaña desde"
                    className="input min-w-0"
                    value={principal.orden_publicidad!.desde}
                    onChange={(e) => {
                      const desde = e.target.value;
                      if (!desde) return;
                      const hasta = principal.orden_publicidad!.hasta;
                      cambiarPrincipal({ desde, hasta: desde > hasta ? desde : hasta });
                      set("fecha_evento", desde);
                    }}
                  />
                  <span className="text-zinc-500">a</span>
                  <input
                    type="date"
                    disabled={congelado}
                    aria-label="Campaña hasta"
                    className="input min-w-0"
                    min={principal.orden_publicidad!.desde}
                    value={principal.orden_publicidad!.hasta}
                    onChange={(e) => e.target.value && cambiarPrincipal({ hasta: e.target.value })}
                  />
                </div>
              </div>
            ) : cat.areas.find((a) => a.id === p.area_id)?.conEvento !== false && (
              <>
                <div className="text-sm">Fecha del evento
                  <div className="mt-1 flex items-center gap-2">
                    <input
                      type="date"
                      min={PRIMER_DIA}
                      disabled={congelado}
                      aria-label="Fecha del evento"
                      className="input min-w-0"
                      value={p.fecha_evento ?? ""}
                      onChange={(e) => {
                        const desde = e.target.value || null;
                        set("fecha_evento", desde);
                        // El "hasta" nunca queda antes del "desde".
                        if (!desde || (p.fecha_evento_hasta && p.fecha_evento_hasta <= desde)) set("fecha_evento_hasta", null);
                      }}
                    />
                    <span className="text-zinc-500">a</span>
                    <input
                      type="date"
                      disabled={congelado || !p.fecha_evento}
                      aria-label="Último día del evento"
                      title="Si dura varios días, cambiala por el último día. Si es un solo día, dejala igual que la de inicio."
                      className="input min-w-0"
                      min={p.fecha_evento ?? PRIMER_DIA}
                      // Un solo día: muestra la misma fecha de inicio (en la base queda vacío).
                      value={p.fecha_evento_hasta ?? p.fecha_evento ?? ""}
                      onChange={(e) => set("fecha_evento_hasta", e.target.value && p.fecha_evento && e.target.value > p.fecha_evento ? e.target.value : null)}
                    />
                  </div>
                </div>
                <label className="text-sm">Lugar <span className="text-zinc-400">(opcional)</span>
                  <input disabled={congelado} className="input mt-1" placeholder="Ej. San Lorenzo, Salta" value={p.lugar ?? ""} onChange={(e) => set("lugar", e.target.value || null)} />
                </label>
              </>
            )}
            {(estado === "enviado" || p.fecha_envio) && (
              <label className="text-sm">Fecha de envío
                <input type="date" min={PRIMER_DIA} disabled={congelado} className="input mt-1" value={p.fecha_envio ?? ""} onChange={(e) => set("fecha_envio", e.target.value || null)} />
                {estado === "enviado" && p.fecha_envio && (() => {
                  const dias = diasEntre(p.fecha_envio, hoy);
                  return (
                    <span className={`mt-1 block text-xs ${dias >= DIAS_SIN_RESPUESTA ? "font-semibold text-red-700" : "text-zinc-500"}`}>
                      {textoDias(dias)}{dias >= DIAS_SIN_RESPUESTA ? " · sin respuesta" : ""}
                    </span>
                  );
                })()}
              </label>
            )}
            <label className="text-sm">Responsable
              <div className="mt-1">
                <SelectorBuscable etiqueta="Responsable" valor={p.responsable ?? null} disabled={congelado} opciones={opcionesResponsable.map((r) => ({ valor: r, texto: r }))} onCambio={(v) => set("responsable", v || null)} />
              </div>
            </label>
            {/* Orden de publicidad: una orden es de un proveedor (razón social de Sigma), para todas sus emisoras. */}
            {ordenes.length > 0 && (
              <div className="text-sm">
                <span>Proveedor de la orden</span>
                <div className="mt-1">
                  <SelectorBuscable
                    etiqueta="Proveedor de la orden"
                    placeholder={proveedorOrden === null ? "Hay varios: elegí uno para todos" : "Escribí para buscar (de Sigma)"}
                    valor={proveedorOrden || null}
                    disabled={congelado}
                    opciones={opcionesProveedorOrden}
                    onCambio={(v) => v && ponerProveedorOrden(v)}
                  />
                </div>
                <span className="mt-1 block text-xs text-zinc-500">Vale para todas las emisoras de la orden y sale en el Excel del proveedor.</span>
              </div>
            )}
            <div className="text-sm sm:col-span-2">
              <span className="text-zinc-500">ID: </span>
              <b>{codigo ?? "se asigna al guardar"}</b>
              <span className="ml-3 text-zinc-500">Versión {version}</span>
              {elaboradoPor && <span className="ml-3 text-zinc-500">Elaboró: <b className="text-zinc-900">{elaboradoPor}</b></span>}
              {p.id && (
                <button type="button" className="ml-3 text-quo-600 hover:underline" onClick={() => setVerDatos(false)}>
                  ▲ Achicar
                </button>
              )}
            </div>
          </fieldset>
          )}

          {!congelado && !soloOrdenes && (
            <ArmadoRapido
              cat={cat}
              lineas={p.lineas}
              presupuestoId={p.id ?? null}
              clienteId={p.cliente_id}
              areaId={p.area_id}
              historial={historial}
              nombreCliente={cat.clientes.find((c) => c.id === p.cliente_id)?.nombre ?? null}
              onAgregar={(nuevas) =>
                setP((prev) => {
                  // Las líneas vacías que quedaron (rubro agregado sin completar) se reemplazan por lo que se agrega.
                  const vacia = (l: LineaInput) => !l.orden_publicidad && !l.concepto.trim() && l.precio_unitario == null && l.cotizacion_total == null;
                  return { ...prev, lineas: agruparPorRubro([...prev.lineas.filter((l) => !vacia(l)), ...nuevas]) };
                })
              }
            />
          )}

          {rubrosConLineas.map((r) => (
            <SeccionRubro
              key={r.id}
              titulo={r.nombre}
              arrastre={congelado ? undefined : arrastre}
              rubroId={r.id}
              lineas={p.lineas.filter((l) => l.rubro_id === r.id)}
              porMedida={!!r.porMedida}
              modo={r.modo ?? "estandar"}
              comparar={(l) => comparar(medidaDe(l), referencias, p.id ?? null, hoy)}
              areaId={p.area_id}
              {...{ cat, params, congelado, setLinea, quitar, cambiarConcepto }}
              guardarEnCatalogo={congelado ? undefined : guardarEnCatalogo}
              corregirProveedor={congelado && p.id ? corregirProveedor : undefined}
              onAgregar={() => agregar(lineaVacia(r.id))}
              marca={p.marca}
              ordenPrincipal={principal?.id}
              onAgregarOrden={
                r.modo === "salidas"
                  ? () => {
                      // La primera orden arranca con el nombre del proyecto y la fecha del evento.
                      const o = ORDEN_VACIA(principal ? hoy : (p.fecha_evento ?? hoy), principal ? "" : p.titulo);
                      if (!principal) set("fecha_evento", o.desde);
                      const orden = { ...lineaVacia(r.id), ...lineaDeOrden(o, params.markupTramo ?? params.markupDefault), orden_publicidad: o };
                      // La línea vacía que queda al agregar el rubro se reemplaza por la orden.
                      const vacia = (l: LineaInput) => l.rubro_id === r.id && !l.orden_publicidad && !l.concepto.trim() && l.precio_unitario == null && l.cotizacion_total == null;
                      setP((prev) => ({ ...prev, lineas: [...prev.lineas.filter((l) => !vacia(l)), orden] }));
                    }
                  : undefined
              }
            />
          ))}
          {sinRubro.length > 0 && (
            <SeccionRubro
              titulo="⚠ Sin rubro (no se puede aprobar)"
              rubroId={null}
              lineas={sinRubro}
              comparar={(l) => comparar(medidaDe(l), referencias, p.id ?? null, hoy)}
              areaId={p.area_id}
              {...{ cat, params, congelado, setLinea, quitar, cambiarConcepto }}
              guardarEnCatalogo={congelado ? undefined : guardarEnCatalogo}
              corregirProveedor={congelado && p.id ? corregirProveedor : undefined}
              onAgregar={() => agregar(lineaVacia(null))}
            />
          )}

          {!congelado && rubrosLibres.length > 0 && (
            <details className="text-sm">
              <summary className="w-fit cursor-pointer text-zinc-500 hover:text-zinc-900">+ Agregar un rubro vacío (para cargar a mano)</summary>
              <div className="mt-2 flex flex-wrap items-center gap-2">
                {rubrosLibres.map((r) => (
                  <button key={r.id} type="button" className="btn-sec" onClick={() => agregar(lineaVacia(r.id))}>+ {r.nombre}</button>
                ))}
              </div>
            </details>
          )}

          <fieldset disabled={congelado} className="card">
            <label className="text-sm">Notas internas
              <textarea className="input mt-1" rows={2} value={p.notas ?? ""} onChange={(e) => set("notas", e.target.value)} />
            </label>
          </fieldset>
        </div>

        {/* Arriba (pantallas medianas): dos recuadros compactos uno al lado del otro. A la derecha (pantallas grandes): columna fija. */}
        <aside className="order-first flex h-fit flex-wrap items-start gap-3 2xl:order-none 2xl:sticky 2xl:top-4 2xl:block 2xl:space-y-3">
          <div className="card w-full space-y-1 p-3 sm:w-[360px] 2xl:w-auto">
            <h2 className="text-sm font-medium">{soloOrdenes ? "Resumen de la orden" : "Resumen"}</h2>
            {/* Lo que se le pasa al cliente: bien a la vista. */}
            <div className="mb-2 rounded-md bg-emerald-600 px-3 py-2 text-white shadow-sm">
              <p className="text-[11px] font-semibold uppercase tracking-wide text-emerald-100">Precio de venta al cliente</p>
              <p className="text-2xl font-bold leading-tight tabular-nums">{pesos(resumen.venta)}</p>
              <p className="text-[11px] text-emerald-100">
                Neto, sin IVA · Con IVA ({decimal(params.ivaPct)} %): <b className="tabular-nums text-white">{pesos(conIva(resumen.venta, params.ivaPct))}</b>
              </p>
            </div>
            {/* Costo presupuestado y, aprobado, el costo real que se va cargando (rojo si se pasa). */}
            <div className="space-y-1.5">
              <div className="flex items-baseline justify-between gap-2 rounded-md border border-zinc-300 bg-zinc-50 px-3 py-1.5">
                <span className="text-[11px] font-semibold uppercase tracking-wide text-zinc-600">{costoRealCargado != null ? "Costo presupuestado" : "Costo total"}</span>
                <span className="whitespace-nowrap text-lg font-bold tabular-nums text-zinc-900">{pesos(resumen.costo)}</span>
              </div>
              {costoRealCargado != null && (() => {
                const pasado = costoRealCargado > resumen.costo + 0.5;
                const pct = resumen.costo > 0 ? (costoRealCargado / resumen.costo) * 100 : null;
                return (
                  <div className={`rounded-md border px-3 py-1.5 ${pasado ? "border-red-300 bg-red-50" : "border-blue-200 bg-blue-50"}`} title="Lo que se va imputando: facturas de compra, horas de personal y lo cargado a mano en Costos reales">
                    <div className="flex items-baseline justify-between gap-2">
                      <span className={`text-[11px] font-semibold uppercase tracking-wide ${pasado ? "text-red-700" : "text-blue-700"}`}>Costo real cargado</span>
                      <span className={`whitespace-nowrap text-lg font-bold tabular-nums ${pasado ? "text-red-700" : "text-blue-800"}`}>{pesos(costoRealCargado)}</span>
                    </div>
                    {pct != null && (
                      <div className="flex items-center gap-2">
                        <div className="h-1.5 flex-1 overflow-hidden rounded-full bg-zinc-200">
                          <div className={`h-full ${pasado ? "bg-red-500" : "bg-blue-500"}`} style={{ width: `${Math.min(100, pct)}%` }} />
                        </div>
                        <span className={`whitespace-nowrap text-[11px] ${pasado ? "font-semibold text-red-700" : "text-blue-800"}`}>
                          {pasado ? `se pasó ${pesos(costoRealCargado - resumen.costo)}` : `${decimal(Math.round(pct))} %`}
                        </span>
                      </div>
                    )}
                  </div>
                );
              })()}
            </div>
            <details className="pt-1">
              <summary className="cursor-pointer text-[13px] text-blue-700">Ver detalle (contribución, margen, impuestos y markup)</summary>
              <div className="space-y-1 pt-1">
                <Fila label={`Impuestos s/venta (${decimal(params.impuestosPct)} %)`} valor={pesos(resumen.impuestos)} />
                <Fila label="Contribución" valor={pesos(resumen.contribucion)} fuerte />
                <Fila
                  label="Margen de contribución"
                  valor={porcentaje(resumen.margenPct)}
                  clase={resumen.venta > 0 && resumen.margenPct < params.margenMinimoPct ? "text-red-700" : ""}
                />
                {resumen.markupTramo != null && !soloOrdenes && (
                  <Fila
                    label={markupTramoFijo != null ? "Markup por tramo (fijo de la v1)" : "Markup por tramo"}
                    valor={markupPct(resumen.markupTramo)}
                  />
                )}
                <Fila label="Markup promedio" valor={resumen.costo > 0 ? markupPct(resumen.markupPromedio) : "—"} />
              </div>
            </details>
            {proyecto && <TodoElProyecto otros={proyecto} este={estado === "rechazado" || estado === "cancelado" ? null : resumen} />}
            {/* Orden de publicidad (PE → Plan de medios): comisión de agencia y descargas, en este mismo Resumen. */}
            {ordenes.map((l, i) => (
              <ResumenOrden
                key={l.id}
                linea={l}
                // La primera orden se llama como el proyecto (también si se renombró ya aprobado).
                orden={i === 0 && p.titulo.trim() ? { ...l.orden_publicidad!, campana: p.titulo.trim() } : l.orden_publicidad!}
                params={params}
                marca={p.marca}
                congelado={congelado}
                setLinea={setLinea}
                titulo={ordenes.length > 1 ? `Orden ${i + 1}${l.orden_publicidad!.campana.trim() ? ` · ${l.orden_publicidad!.campana.trim()}` : ""}` : soloOrdenes ? undefined : "Orden de publicidad"}
              />
            ))}
          </div>

          <div className="card w-full space-y-1 p-3 sm:w-[360px] 2xl:w-auto">
            <div className="flex flex-col gap-1.5">
              {!congelado && (
                <BotonGuardar
                  pendiente={pendiente}
                  guardar={guardar}
                  // "Guardar y marcar como Enviado" solo mientras está en borrador.
                  guardarYEnviar={estado === "borrador" ? guardarYEnviar : undefined}
                />
              )}
              {!congelado && p.id && <button className="btn-sec" onClick={aprobar} disabled={pendiente}>Aprobar y congelar</button>}
              {!congelado && desactualizadas > 0 && (
                <button
                  className="btn-sec"
                  onClick={actualizarPrecios}
                  disabled={pendiente}
                  title="En Conceptos cambió la tarifa o el markup de estos conceptos desde que se cargaron en el presupuesto"
                >
                  Actualizar {desactualizadas === 1 ? "1 precio" : `${desactualizadas} precios`} desde Conceptos
                </button>
              )}
              {estado === "enviado" && p.id && (
                <button
                  className="btn-sec"
                  onClick={() => ejecutar(() => crearNuevaVersion(p.id!), () => { borrador.limpiar(); router.refresh(); })}
                  disabled={pendiente}
                  title="Guarda la versión que se mandó al cliente y abre una nueva para modificar"
                >
                  Crear nueva versión
                </button>
              )}
              {p.id && <p className="pt-1 text-xs font-semibold uppercase tracking-wide text-zinc-500">Estado del presupuesto</p>}
              {p.id && (
                <div className="grid grid-cols-2 gap-2">
                  <label className="text-sm">Estado
                    <select
                      className={`input mt-1 font-medium ${COLOR_ESTADO[comercial]}`}
                      value={comercial}
                      disabled={pendiente}
                      onChange={(e) => {
                        const v = e.target.value;
                        if (v === comercial) return;
                        // Aprobado → "Desaprobar": vuelve a Enviado para editar todo (si no tiene FC).
                        if (v === "desaprobar") {
                          if (window.confirm("¿Desaprobar este presupuesto?\n\nVuelve a Enviado y se puede editar todo. Sale de Facturación hasta que lo vuelvas a aprobar (la OC y los comentarios se conservan). Solo se puede si todavía no tiene FC.")) ejecutar(() => desaprobarPresupuesto(p.id!));
                          else e.target.value = comercial;
                          return;
                        }
                        ejecutar(() => cambiarEstado(p.id!, v as Estado));
                      }}
                    >
                      {opcionesEstado.map((e) => <option key={e} value={e} className="bg-white text-zinc-900">{ETIQUETA_ESTADO[e]}</option>)}
                      {congelado && <option value="desaprobar" className="bg-white text-zinc-900">Desaprobar (volver a Enviado)</option>}
                    </select>
                  </label>
                  {congelado && (
                    <label className="text-sm">Ejecución
                      <select
                        className={`input mt-1 font-medium ${COLOR_EJECUCION[estado as (typeof ETAPAS_EJECUCION)[number]]}`}
                        value={estado}
                        disabled={pendiente}
                        onChange={(e) => ejecutar(() => cambiarEstado(p.id!, e.target.value as Estado))}
                      >
                        {ETAPAS_EJECUCION.map((e) => <option key={e} value={e} className="bg-white text-zinc-900">{ETIQUETA_EJECUCION[e]}</option>)}
                      </select>
                    </label>
                  )}
                  {/* Trade (áreas sin evento): fecha de certificación, el último paso. No cambia el estado. */}
                  {congelado && cat.areas.find((a) => a.id === p.area_id)?.conEvento === false && (
                    <label className="col-span-2 text-sm">Fecha de certificación
                      <input
                        type="date" min={PRIMER_DIA}
                        className="input mt-1"
                        defaultValue={fechaCertificacion ?? ""}
                        disabled={pendiente}
                        onBlur={(e) => {
                          const v = e.target.value || null;
                          if (v !== fechaCertificacion) ejecutar(() => guardarFechaCertificacion(p.id!, v));
                        }}
                      />
                      <span className="mt-1 block text-xs text-zinc-500">Cuando está todo terminado en el PDV.</span>
                    </label>
                  )}
                </div>
              )}
              {p.id && (
                <div className="space-y-2 border-t border-zinc-100 pt-2">
                  <p className="text-xs font-semibold uppercase tracking-wide text-zinc-500">Ir a</p>
                  <Link className="flex items-center gap-3 rounded-lg border border-blue-200 bg-blue-50 px-3 py-2 text-blue-800 hover:bg-blue-100" href={`/presupuestos/${p.id}/costos`}>
                    <span className="text-lg" aria-hidden>📊</span>
                    <span>
                      <span className="block text-sm font-semibold">Costos reales y control</span>
                    </span>
                  </Link>
                  {soloOrdenes ? (
                    // Orden de publicidad: al cliente se le manda el Excel de cliente.
                    ordenes.map((l, i) => (
                      <button
                        key={l.id}
                        type="button"
                        className="flex w-full items-center gap-3 rounded-lg border border-zinc-300 bg-white px-3 py-2 text-left hover:bg-zinc-50"
                        onClick={() =>
                          descargarExcelOrden(l.orden_publicidad!, "cliente", {
                            marca: p.marca,
                            markupDefault: params.markupTramo ?? params.markupDefault,
                          })
                        }
                      >
                        <span className="text-lg" aria-hidden>⬇</span>
                        <span>
                          <span className="block text-sm font-semibold">Excel para el cliente{ordenes.length > 1 ? ` · orden ${i + 1}` : ""}</span>
                        </span>
                      </button>
                    ))
                  ) : (
                  <Link className="flex items-center gap-3 rounded-lg border border-zinc-300 bg-white px-3 py-2 hover:bg-zinc-50" href={`/presupuestos/${p.id}/cliente`}>
                      <span className="text-lg" aria-hidden>👁️</span>
                      <span>
                        <span className="block text-sm font-semibold">Vista cliente</span>
                      </span>
                    </Link>
                  )}
                </div>
              )}
              {agregados}
              {p.id && (
                <button
                  className="self-start text-sm text-zinc-600 underline hover:text-zinc-900 disabled:opacity-50"
                  disabled={pendiente}
                  title="Crea un presupuesto nuevo en borrador con los mismos datos y líneas"
                  onClick={() =>
                    window.confirm("¿Crear una copia de este presupuesto? Se copia lo guardado (si hiciste cambios, guardalos antes).") &&
                    ejecutar(() => duplicarPresupuesto(p.id!), (nuevo) => nuevo && router.push(`/presupuestos/${nuevo}`))
                  }
                >
                  ⧉ Duplicar
                </button>
              )}

              {p.id && (versiones.length > 0 || version > 1) && (
                <div className="space-y-1 border-t border-zinc-100 pt-2 text-sm">
                  <p className="text-xs font-semibold uppercase tracking-wide text-zinc-500">Versiones</p>
                  {[...versiones]
                    .filter((v) => v.version !== version || congelado)
                    .sort((a, b) => b.version - a.version)
                    .map((v) => (
                      <div key={v.version} className="flex items-baseline justify-between gap-2">
                        <span>
                          v{v.version} <span className="text-zinc-500">· {v.estado === "enviado" ? "enviada" : v.estado === "borrador" ? "guardada" : "aprobada"} {fecha(v.aprobadoAt)}</span>
                          {v.venta != null && <span className="text-zinc-500"> · {pesos(v.venta)}</span>}
                        </span>
                        <span className="flex items-center gap-3 whitespace-nowrap">
                          <Link className="underline" href={`/presupuestos/${p.id}/cliente?version=${v.version}`}>Ver</Link>
                          {!congelado && v.estado === "enviado" && (
                            <button
                              type="button"
                              className="text-emerald-700 underline disabled:opacity-50"
                              disabled={pendiente}
                              title="El cliente aprobó esta versión"
                              onClick={() => {
                                if (window.confirm(`¿Aprobar la versión ${v.version}? La versión ${version} queda guardada en Versiones.`)) {
                                  ejecutar(() => aprobarVersion(p.id!, v.version), () => { borrador.limpiar(); router.refresh(); });
                                }
                              }}
                            >
                              Aprobar esta
                            </button>
                          )}
                        </span>
                      </div>
                    ))}
                  {!congelado && (
                    <div className="flex items-baseline justify-between gap-2">
                      <span>v{version} <span className="text-zinc-500">· la que estás editando</span></span>
                    </div>
                  )}
                </div>
              )}
              {p.id && (
                <div className="border-t border-zinc-100 pt-2">
                  <button
                    type="button"
                    className="text-sm text-red-700 underline hover:text-red-900 disabled:opacity-50"
                    disabled={pendiente}
                    onClick={() =>
                      window.confirm(
                        `¿Eliminar ${codigo ?? "este presupuesto"}${p.titulo ? ` · ${p.titulo}` : ""}?\n\n` +
                          "Va a la Papelera: deja de verse en Presupuestos, Facturación y Panel. Se puede restaurar desde Presupuestos → Papelera.",
                      ) && ejecutar(() => eliminarPresupuesto(p.id!), () => { borrador.limpiar(); router.push("/presupuestos"); })
                    }
                  >
                    Eliminar presupuesto
                  </button>
                </div>
              )}
            </div>
            {mensaje && <p className={`pt-2 text-sm ${mensaje.ok ? "text-green-700" : "text-red-700"}`}>{mensaje.texto}</p>}
          </div>

          {!soloOrdenes && (
          <div className="card w-full space-y-2 p-3 sm:w-[340px] 2xl:w-auto">
            <h2 className="text-sm font-medium">Resumen por rubro</h2>
            <table className="w-full text-sm">
              <thead><tr><th className="th">Rubro</th><th className="th text-right">Venta</th></tr></thead>
              <tbody>
                {resumen.porRubro.filter((r) => r.costo > 0).map((r) => (
                  <tr key={r.rubro.id}>
                    <td className="td">
                      {r.rubro.nombre}
                      {r.alerta && <div className="text-xs text-amber-700">⚠ {r.alerta}</div>}
                    </td>
                    <td className="td text-right tabular-nums">{pesos(r.venta)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
          )}
        </aside>
      </div>
    </div>
  );
}

function SeccionRubro({
  titulo,
  rubroId,
  lineas: todas,
  cat,
  params,
  congelado,
  setLinea,
  quitar,
  cambiarConcepto,
  onAgregar,
  porMedida = false,
  modo = "estandar",
  comparar: compararLinea,
  areaId,
  arrastre,
  corregirProveedor,
  guardarEnCatalogo,
  marca = null,
  onAgregarOrden,
  ordenPrincipal,
}: {
  /** Línea escrita a mano → Catálogo (no se ofrece si el presupuesto está congelado). */
  guardarEnCatalogo?: (l: LineaInput) => void;
  /** Id de la primera orden del presupuesto: no repite campaña, fechas ni marca (están arriba). */
  ordenPrincipal?: string;
  /** Marca del presupuesto (va en el Excel de la orden de publicidad). */
  marca?: string | null;
  /** Plan de medios (Proyectos especiales): agrega una orden de publicidad. */
  onAgregarOrden?: () => void;
  areaId: string | null;
  /** Aprobado: el proveedor se puede cambiar igual (el resto de la línea queda bloqueado). */
  corregirProveedor?: (l: LineaInput, proveedor: string | null) => void;
  /** Arrastrar el rubro y sus líneas (no está en "Sin rubro" ni en una versión aprobada). */
  arrastre?: Arrastre;
  titulo: string;
  rubroId: string | null;
  lineas: LineaInput[];
  porMedida?: boolean;
  modo?: ModoRubro;
  comparar: (l: LineaInput) => Comparacion;
  cat: Catalogo;
  params: Catalogo["parametros"];
  congelado: boolean;
  setLinea: (id: string, c: Partial<LineaInput>) => void;
  quitar: (id: string) => void;
  cambiarConcepto: (l: LineaInput, texto: string) => void;
  onAgregar: () => void;
}) {
  const listaId = `conceptos-${rubroId ?? "todos"}`;
  const delArea = conceptosParaArea(cat.conceptos, areaId);
  // Proveedores de este rubro primero; después los que no tienen rubro asignado.
  const provs = proveedoresParaRubro(cat.proveedores, rubroId);
  const listaProveedoresId = `proveedores-${rubroId ?? "todos"}`;
  // Vía pública: en Observaciones se elige el soporte (cargado en Proveedores) y se completa el proveedor.
  const soportes = modo === "periodo" ? (cat.medios ?? []).filter((m) => m.clase === "soporte") : [];
  const listaSoportesId = `soportes-${rubroId ?? "todos"}`;
  const cambiarObservaciones = (l: LineaInput, v: string) => {
    const s = buscarSoporte(soportes, v);
    setLinea(l.id, s ? { observaciones: v, proveedor: s.proveedor, ...(l.concepto.trim() ? {} : { concepto: s.tipo ?? "" }) } : { observaciones: v });
  };
  const conceptos = rubroId ? delArea.filter((c) => c.rubro_id === rubroId) : delArea;
  // Concepto según el proveedor elegido en la línea: si ese proveedor tiene conceptos, solo esos; si no, todos.
  const clave = (t: string | null | undefined) => (t ?? "").trim().toLowerCase();
  const provsConConceptos = [...new Set(conceptos.map((c) => clave(c.proveedor)).filter(Boolean))];
  const listaDe = (l: { proveedor?: string | null }) => {
    const i = provsConConceptos.indexOf(clave(l.proveedor));
    return i >= 0 ? `${listaId}-p${i}` : listaId;
  };
  // Las órdenes de publicidad se muestran aparte (con su calendario); en la tabla quedan las demás líneas.
  const ordenes = todas.filter((l) => l.orden_publicidad);
  const lineas = todas.filter((l) => !l.orden_publicidad);
  const principal = ordenes.find((l) => l.id === ordenPrincipal);
  const aLineaV = (l: Parameters<typeof aLinea>[0]) => ({ ...aLinea(l), ventaFija: modo === "venta" });
  const calcTodas = todas.map((l) => calcularLinea(aLineaV(l), params));
  const calc = lineas.map((l) => calcularLinea(aLineaV(l), params));
  const costo = calcTodas.reduce((s, r) => s + r.costo, 0);
  const venta = calcTodas.reduce((s, r) => s + r.venta, 0);
  const rubroDnd = arrastre && rubroId ? arrastre.elemento("rubro", rubroId, "rubros") : null;
  // Columnas de la tabla según cómo se cotiza el rubro.
  const col = {
    precio: modo === "periodo" ? "Costo unit. / mes" : modo === "salidas" ? "Costo por salida" : modo === "venta" ? "Precio de venta" : "Precio unit.",
    cantidad: modo === "salidas" ? "Salidas" : modo === "periodo" ? "Cantidad" : "Cant.",
    horas: modo === "estandar",
    dias: modo === "salidas" ? null : modo === "periodo" ? "Meses" : "Días",
  };
  /** Props de arrastre de una fila (solo dentro del mismo rubro). */
  const filaDnd = (id: string) => {
    if (!arrastre) return { className: "" };
    const { estado, ...resto } = arrastre.elemento("linea", id, rubroId ?? "sin-rubro");
    return { ...resto, className: estado };
  };

  // Aprobado y sin observaciones: la columna no ocupa lugar (así el concepto se lee entero).
  const conObs = !congelado || lineas.some((l) => !!l.observaciones?.trim());
  return (
    <section className={`card space-y-3 ${rubroDnd?.estado ?? ""}`} {...(rubroDnd ? { draggable: rubroDnd.draggable, onDragStart: rubroDnd.onDragStart, onDragOver: rubroDnd.onDragOver, onDrop: rubroDnd.onDrop, onDragEnd: rubroDnd.onDragEnd } : {})}>
      <div className="flex flex-wrap items-baseline justify-between gap-2">
        <h2 className="flex items-center gap-2 font-medium">
          {arrastre && rubroId && arrastre.manija("rubro", rubroId, `Arrastrá para mover el rubro ${titulo}`)}
          {titulo}
          {ordenes.length > 0 && <span className="text-sm font-normal text-zinc-500">· Orden de publicidad</span>}
        </h2>
        <span className="text-sm text-zinc-500">
          Costo <b className="tabular-nums text-zinc-900">{pesos(costo)}</b> · Venta <b className="tabular-nums text-zinc-900">{pesos(venta)}</b>
          {!congelado && principal && (
            <button type="button" className="ml-3 text-red-700 underline hover:text-red-900" onClick={() => window.confirm("¿Quitar esta orden de publicidad del presupuesto?") && quitar(principal.id)}>
              Quitar orden
            </button>
          )}
        </span>
      </div>
      <datalist id={listaId}>{conceptos.map((c) => <option key={c.id} value={c.nombre} />)}</datalist>
      {provsConConceptos.map((pv, i) => (
        <datalist key={pv} id={`${listaId}-p${i}`}>
          {conceptos.filter((c) => clave(c.proveedor) === pv).map((c) => <option key={c.id} value={c.nombre} />)}
        </datalist>
      ))}
      {soportes.length > 0 && (
        <datalist id={listaSoportesId}>{soportes.map((x) => <option key={x.id} value={descripcionSoporte(x)} label={x.proveedor} />)}</datalist>
      )}
      <datalist id={listaProveedoresId}>
        {[...provs.delRubro, ...provs.sinAsignar].map((x) => <option key={x} value={x} />)}
      </datalist>
      {ordenes.map((l) => (
        <OrdenPublicidad
          key={l.id}
          linea={l}
          orden={l.orden_publicidad!}
          params={params}
          marca={marca}
          congelado={congelado}
          proveedores={[...provs.delRubro, ...provs.sinAsignar]}
          setLinea={setLinea}
          quitar={quitar}
          principal={l.id === ordenPrincipal}
          emisoras={cat.medios ?? []}
        />
      ))}
      {(lineas.length > 0 || !ordenes.length) && (
      <div className="-mx-4 overflow-x-auto px-4">
        <fieldset disabled={congelado}>
          {porMedida ? (
            <TablaMedidas
              lineas={lineas}
              calc={calc}
              comparaciones={lineas.map(compararLinea)}
              params={params}
              congelado={congelado}
              listaId={listaId}
              listaDe={listaDe}
              proveedores={provs}
              conMedidas={modo === "medida"}
              filaDnd={filaDnd}
              arrastre={arrastre}
              corregirProveedor={corregirProveedor}
              {...{ setLinea, quitar, cambiarConcepto }}
            />
          ) : (
          <table className="tabla-liviana w-full min-w-[880px] table-fixed">
            {/* Anchos fijos para los números; concepto y observaciones se reparten el resto: entra sin barra al costado. */}
            <thead>
              <tr>
                {/* Quitar y arrastrar: solo si se puede editar (aprobado no deja el hueco en blanco). */}
                {!congelado && <th className="w-11" />}
                <th className="th w-28">Proveedor</th>
                <th className="th">Concepto</th>
                <th className="th w-20">Unidad</th>
                <th className="th w-28">{col.precio}</th>
                <th className="th w-14">{col.cantidad}</th>
                {col.horas && <th className="th w-14">Horas</th>}
                {col.dias && <th className="th w-14">{col.dias}</th>}
                <th className="th w-24 text-right">Costo</th>
                <th className="th w-14">Markup</th>
                <th className="th w-24 text-right">Venta</th>
              </tr>
            </thead>
            <tbody>
              {lineas.map((l, i) => {
                const r = calc[i];
                const { className: dndClase, ...dnd } = filaDnd(l.id);
                return (
                  <tr key={l.id} {...dnd} className={`${l.cantidad === 0 ? "bg-red-50/60" : ""} ${dndClase}`}>
                    {!congelado && (
                      <td className="td w-12 whitespace-nowrap pr-0">
                        <AccionesLinea arrastre={arrastre} id={l.id} onQuitar={() => quitar(l.id)} />
                      </td>
                    )}
                    <td className="td">
                      {corregirProveedor ? (
                        <ProveedorAprobado valor={l.proveedor} delRubro={provs.delRubro} sinAsignar={provs.sinAsignar} className="input" onElegir={(v) => corregirProveedor(l, v)} />
                      ) : (
                        <input className="input" title={l.proveedor ?? undefined} list={listaProveedoresId} value={l.proveedor ?? ""} aria-label="Proveedor" onChange={(e) => setLinea(l.id, { proveedor: e.target.value })} />
                      )}
                    </td>
                    <td className="td">
                      <input className="input" title={l.concepto || undefined} list={listaDe(l)} value={l.concepto} aria-label="Concepto" placeholder={l.proveedor && listaDe(l) !== listaId ? `Conceptos de ${l.proveedor}` : "Elegí o escribí"} onChange={(e) => cambiarConcepto(l, e.target.value)} />
                      {/* Observaciones: una línea chica debajo del concepto (no ocupa una columna). */}
                      {conObs && (
                        <CampoComentario
                          etiqueta="Observaciones"
                          className="input obs mt-0.5 py-0.5 text-xs text-zinc-600"
                          valor={l.observaciones ?? ""}
                          lista={soportes.length ? listaSoportesId : undefined}
                          placeholder={soportes.length ? "Soporte: elegí o escribí" : "+ observación"}
                          onCambio={(v) => cambiarObservaciones(l, v)}
                        />
                      )}
                      {guardarEnCatalogo && !l.concepto_id && l.concepto.trim() && l.rubro_id && (
                        <button
                          type="button"
                          className="mt-0.5 block text-[11px] text-quo-600 hover:underline"
                          title={`«${l.concepto}» no está en el Catálogo: queda solo en este presupuesto. Tocá para guardarlo en el Catálogo con este proveedor y precio.`}
                          onClick={() => guardarEnCatalogo(l)}
                        >
                          ＋ guardar en Catálogo
                        </button>
                      )}
                    </td>
                    <td className="td"><input className="input" list="lista-unidades" value={l.unidad ?? ""} aria-label="Unidad" onChange={(e) => setLinea(l.id, usaHoras(e.target.value) ? { unidad: e.target.value } : { unidad: e.target.value, horas: null })} /></td>
                    <td className="td"><CampoPesos valor={l.precio_unitario} etiqueta="Precio unitario" className="input" onCambio={(v) => setLinea(l.id, { precio_unitario: v })} /></td>
                    <td className="td"><CampoNumero valor={l.cantidad} etiqueta="Cantidad" className="input" onCambio={(v) => setLinea(l.id, { cantidad: v })} /></td>
                    {col.horas && <td className="td">
                      {/* Por Unidad o Servicio no se cargan horas (si una línea vieja tiene horas distintas de 1, se siguen mostrando). */}
                      {usaHoras(l.unidad) || (l.horas != null && l.horas !== 1) ? (
                        <CampoNumero valor={l.horas} etiqueta="Horas" className="input" onCambio={(v) => setLinea(l.id, { horas: v })} />
                      ) : (
                        <span className="block text-center text-zinc-300" title="Por Unidad o Servicio: solo cantidad y días">—</span>
                      )}
                    </td>}
                    {col.dias && <td className="td"><CampoNumero valor={l.dias} etiqueta={col.dias} className="input" onCambio={(v) => setLinea(l.id, { dias: v })} /></td>}
                    <td className="td text-right tabular-nums">{pesos(r.costo)}</td>
                    <td className="td">
                      <CampoNumero valor={l.markup} etiqueta="Markup (override)" className="input" placeholder={decimal(params.markupTramo ?? l.markup_concepto ?? params.markupDefault)} onCambio={(v) => setLinea(l.id, { markup: v })} />
                    </td>
                    <td className="td text-right tabular-nums">{pesos(r.venta)}</td>
                  </tr>
                );
              })}
            </tbody>
          </table>
          )}
        </fieldset>
      </div>
      )}
      {!congelado && (
        <div className="flex flex-wrap gap-2">
          <button type="button" className="btn-sec" onClick={onAgregar}>+ Agregar línea</button>
          {onAgregarOrden && <button type="button" className="btn-sec" onClick={onAgregarOrden}>+ Orden de publicidad</button>}
        </div>
      )}
    </section>
  );
}

/** Igual que en la vista cliente: IVA redondeado a centavos sobre el subtotal. */
const conIva = (neto: number, ivaPct: number) => {
  const subtotal = Math.round(neto * 100) / 100;
  return subtotal + Math.round(subtotal * ivaPct) / 100;
};

/** Markup como porcentaje sobre el costo: × 1,7 → "70 %". */
const markupPct = (m: number) => porcentaje(Math.round((m - 1) * 10000) / 100);

function Fila({ label, valor, fuerte, clase = "" }: { label: string; valor: string; fuerte?: boolean; clase?: string }) {
  return (
    <div className={`flex justify-between gap-2 text-[13px] ${fuerte ? "font-semibold" : ""}`}>
      <span>{label}</span>
      <span className={`whitespace-nowrap tabular-nums ${clase}`}>{valor}</span>
    </div>
  );
}

/** "Guardar borrador" con un desplegable para guardar y marcarlo como Enviado en el mismo paso. */
function BotonGuardar({ pendiente, guardar, guardarYEnviar }: { pendiente: boolean; guardar: () => void; guardarYEnviar?: () => void }) {
  const [abierto, setAbierto] = useState(false);
  if (!guardarYEnviar) {
    return <button className="btn" onClick={guardar} disabled={pendiente}>{pendiente ? "Guardando…" : "Guardar borrador"}</button>;
  }
  return (
    <div className="relative flex" onBlur={(e) => !e.currentTarget.contains(e.relatedTarget) && setAbierto(false)}>
      <button className="btn flex-1 rounded-r-none" onClick={guardar} disabled={pendiente}>{pendiente ? "Guardando…" : "Guardar borrador"}</button>
      <button
        type="button"
        className="btn rounded-l-none border-l border-zinc-600 px-2.5"
        aria-label="Más opciones para guardar"
        aria-haspopup="menu"
        aria-expanded={abierto}
        disabled={pendiente}
        onClick={() => setAbierto((a) => !a)}
      >
        ▾
      </button>
      {abierto && (
        <div role="menu" className="absolute right-0 top-full z-20 mt-1 w-full min-w-56 overflow-hidden rounded-md border border-zinc-200 bg-white shadow-lg">
          <button type="button" role="menuitem" className="block w-full px-3 py-2 text-left text-sm hover:bg-zinc-50" onClick={() => { setAbierto(false); guardar(); }}>
            Guardar borrador
          </button>
          <button type="button" role="menuitem" className="block w-full border-t border-zinc-100 px-3 py-2 text-left text-sm hover:bg-zinc-50" onClick={() => { setAbierto(false); guardarYEnviar(); }}>
            Guardar y marcar como <b>Enviado</b>
            <span className="block text-xs text-zinc-500">Guarda la fecha de envío de hoy</span>
          </button>
        </div>
      )}
    </div>
  );
}

/** Original + agregados: costo, venta y margen de todo el proyecto. Este presupuesto se suma en vivo. */
function TodoElProyecto({ otros, este }: { otros: { costo: number; venta: number; contribucion: number; agregados: number }; este: { costo: number; venta: number; contribucion: number } | null }) {
  const costo = otros.costo + (este?.costo ?? 0);
  const venta = otros.venta + (este?.venta ?? 0);
  const contribucion = otros.contribucion + (este?.contribucion ?? 0);
  const n = otros.agregados - (este ? 0 : 1);
  return (
    <div className="mt-2 space-y-0.5 rounded-md border border-emerald-300 bg-emerald-50 px-3 py-2 text-sm">
      <p className="text-[11px] font-semibold uppercase tracking-wide text-emerald-900">Todo el proyecto</p>
      <p className="pb-1 text-xs text-emerald-800">Original + {n} {n === 1 ? "agregado" : "agregados"}</p>
      <div className="flex justify-between gap-2"><span>Costo</span><span className="tabular-nums">{pesos(costo)}</span></div>
      <div className="flex justify-between gap-2"><span>Venta</span><span className="font-semibold tabular-nums">{pesos(venta)}</span></div>
      <div className="flex justify-between gap-2"><span>Margen</span><span className="font-semibold tabular-nums">{porcentaje(venta ? (contribucion / venta) * 100 : 0)}</span></div>
    </div>
  );
}
