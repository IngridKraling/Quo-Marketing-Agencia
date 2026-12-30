"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { Fragment, useEffect, useState, useTransition, type ReactNode } from "react";
import { cambiarEstado, cruzarSigmaCompras, cruzarSigmaVentas, marcarCobrada, marcarCuotaPagada, marcarFcEnviada, registrarPedidoOC, usarFcSigma } from "@/app/actions";
import type { Sugerencia } from "@/lib/sigma/ventas";
import { fecha, pesos } from "@/lib/formato";
import { alfabetico } from "@/lib/opciones";
import { DIAS_CERRAR_COSTOS, DIAS_PAGO, calcularPendientes, type Alerta, type PendCompra, type PendFactura, type PendPpto } from "@/lib/pendientes";

const CHIP: Record<string, string> = {
  rojo: "bg-red-100 text-red-800",
  ambar: "bg-amber-100 text-amber-900",
  verde: "bg-green-100 text-green-800",
  azul: "bg-blue-100 text-blue-800",
  gris: "bg-zinc-100 text-zinc-700",
};
const Chip = ({ color, children }: { color: keyof typeof CHIP; children: ReactNode }) => (
  <span className={`inline-block whitespace-nowrap rounded-full px-2 py-0.5 text-[11px] font-semibold ${CHIP[color]}`}>{children}</span>
);
const dd = (iso: string) => iso.slice(8, 10) + "/" + iso.slice(5, 7);
const hace = (n: number) => (n <= 0 ? "hoy" : `hace ${n} ${n === 1 ? "día" : "días"}`);
const parte = (f: PendFactura) => (f.partes > 1 ? ` · parte ${f.orden + 1} de ${f.partes}` : "");

/** Importe redondeado (sin centavos): en Pendientes se lee más rápido; el detalle completo está adentro. */
const plata = (n: number) => `$ ${Math.round(n).toLocaleString("es-AR")}`;

function Nombre({ p, f, extra, junto }: { p: PendPpto; f?: PendFactura; extra?: ReactNode; junto?: ReactNode }) {
  return (
    <div className="min-w-0">
      <Link href={`/presupuestos/${p.id}`} className="font-medium hover:underline">{p.titulo}</Link>
      <span className="ml-1.5 font-mono text-[11px] text-zinc-400">{p.codigo}</span>
      <div className="mt-0.5 flex flex-wrap items-center gap-x-1.5 gap-y-1 text-xs text-zinc-500">
        <span>{[p.cliente, p.marca].filter(Boolean).join(" · ") || "—"}{f ? parte(f) : ""}</span>
        {extra && <span>· {extra}</span>}
        {junto}
      </div>
    </div>
  );
}

/** Una tarjeta de Pendientes. Si no hay nada, no se muestra (va en «Al día»). */
function Seccion({ id, titulo, cuenta, ayuda, total, children }: { id: string; titulo: string; cuenta: number; ayuda?: string; total?: number; children: ReactNode }) {
  if (!cuenta) return null;
  return (
    <section id={id} className="card scroll-mt-4 overflow-hidden p-0">
      <h2 className="flex items-center gap-2 border-b border-zinc-200 px-4 py-2.5 text-[15px] font-semibold">
        {titulo}
        <span className="rounded-full bg-zinc-100 px-2 text-xs font-semibold text-zinc-600">{cuenta}</span>
        {ayuda && (
          <span className="inline-flex size-4 cursor-help items-center justify-center rounded-full border border-zinc-300 text-[10px] font-semibold text-zinc-400" title={ayuda}>i</span>
        )}
        {total != null && <span className="ml-auto text-sm font-medium tabular-nums text-zinc-500">{plata(total)}</span>}
      </h2>
      <div className="divide-y divide-zinc-100">{children}</div>
    </section>
  );
}

/** Subgrupo dentro de una tarjeta: de quién depende el próximo paso. */
const Sub = ({ quien, titulo }: { quien: "vos" | "cliente"; titulo: string }) => (
  <p className="flex items-center gap-2 px-4 pb-1 pt-3 text-[11px] font-semibold uppercase tracking-wide text-zinc-400">
    <Chip color={quien === "vos" ? "ambar" : "azul"}>{quien === "vos" ? "Te toca" : "Cliente"}</Chip>
    {titulo}
  </p>
);

/** Fila: nombre a la izquierda, importe y acción a la derecha. */
const Fila = ({ children, importe, accion }: { children: ReactNode; importe?: number; accion?: ReactNode }) => (
  <div className="flex items-center gap-4 px-4 py-2.5 text-sm">
    <div className="min-w-0 flex-1">{children}</div>
    {importe != null && <div className="w-28 shrink-0 text-right font-medium tabular-nums">{plata(importe)}</div>}
    {accion && <div className="flex shrink-0 items-center justify-end gap-1.5">{accion}</div>}
  </div>
);

/** Acciones secundarias, escondidas en «⋯». */
function Mas({ children }: { children: ReactNode }) {
  return (
    <details className="relative">
      <summary className="cursor-pointer list-none rounded-md px-1.5 text-lg leading-6 text-zinc-400 hover:bg-zinc-100 hover:text-zinc-700 [&::-webkit-details-marker]:hidden" title="Más opciones">⋯</summary>
      <div className="absolute right-0 z-20 mt-1 flex w-48 flex-col gap-1 rounded-lg border border-zinc-200 bg-white p-1.5 text-left text-xs shadow-lg">{children}</div>
    </details>
  );
}

/** Comentario de Facturación debajo de la factura (si tiene). */
const Comentario = ({ f }: { f: PendFactura }) =>
  f.comentarios?.trim() ? <span className="italic text-zinc-600" title="Comentario cargado en Facturación">💬 {f.comentarios}</span> : null;

/** Agrupa por "Cliente · Marca" (A → Z, OTROS al final). */
function porMarca<T extends { p: PendPpto | null }>(items: T[]): [string, T[]][] {
  const grupos = new Map<string, T[]>();
  for (const x of items) {
    const k = [x.p?.cliente, x.p?.marca].filter(Boolean).join(" · ") || "Sin cliente";
    grupos.set(k, [...(grupos.get(k) ?? []), x]);
  }
  return [...grupos.entries()].sort((a, b) => alfabetico(a[0], b[0]));
}

/** Pestaña Pendientes: lo que hay que hacer, con un botón para resolver cada cosa. */
export function PendientesVista({ pptos, facturas, compras = [], hoy }: { pptos: PendPpto[]; facturas: PendFactura[]; compras?: PendCompra[]; hoy: string }) {
  const router = useRouter();
  const [pendiente, startTransition] = useTransition();
  const [aviso, setAviso] = useState<{ ok: boolean; texto: string } | null>(null);
  const [cobrando, setCobrando] = useState<{ id: string; fecha: string } | null>(null);
  const r = calcularPendientes(pptos, facturas, hoy, compras);

  const ejecutar = (fn: () => Promise<{ ok: boolean; mensaje: string } | null>) =>
    startTransition(async () => {
      const res = await fn();
      setAviso(res ? { ok: res.ok, texto: res.mensaje } : null);
      if (res?.ok) router.refresh();
    });
  const boton = (texto: string, onClick: () => void, principal = false) => (
    <button type="button" disabled={pendiente} onClick={onClick} className={`${principal ? "btn" : "btn-sec"} whitespace-nowrap px-2.5 py-1 text-xs`}>
      {texto}
    </button>
  );
  // Facturas de Sigma: FC sugeridas y cobranzas que se marcan solas.
  const [sigma, setSigma] = useState<{ cargando: boolean; sugerencias: Record<string, Sugerencia[]>; error?: string; cobradas?: number }>({ cargando: true, sugerencias: {} });
  useEffect(() => {
    let vivo = true;
    Promise.all([cruzarSigmaVentas(), cruzarSigmaCompras().catch(() => ({ pagadas: 0 }))])
      .then(([res, compras]) => {
        if (!vivo) return;
        setSigma({ cargando: false, sugerencias: res.sugerencias, error: res.error, cobradas: res.cobradas });
        if (res.cobradas || compras.pagadas) router.refresh();
      })
      .catch((e) => vivo && setSigma({ cargando: false, sugerencias: {}, error: e instanceof Error ? e.message : String(e) }));
    return () => {
      vivo = false;
    };
  }, [router]);
  const enSigma = (f: PendFactura) =>
    (sigma.sugerencias[f.id] ?? []).map((s) => (
      <span key={s.sigmaId} className="mt-1.5 flex w-fit flex-wrap items-center gap-2 rounded-md bg-sky-50 px-2 py-1 text-xs text-sky-900">
        🔎 En Sigma: <b>{s.fc}</b> · {fecha(s.fecha)} · {pesos(s.subtotal)}
        {boton("Usar esta", () => ejecutar(() => usarFcSigma(f.id, s.fc, s.fecha)), true)}
      </span>
    ));
  /** Lleva a esa fila de Facturación, con «Buscar en Sigma» abierto, para poner la FC si ya se facturó. */
  const irAFacturar = (f: PendFactura, p: { codigo?: string | null; titulo: string }) => `/facturacion?mostrar=pendiente&q=${encodeURIComponent(p.codigo || p.titulo)}&fila=${f.id}`;
  const yaFacture = (f: PendFactura, p: { codigo?: string | null; titulo: string }) => (
    <Mas>
      <Link className="rounded-md px-2 py-1.5 hover:bg-zinc-100" href={irAFacturar(f, p)} title="Si ya está facturada en Sigma, te lleva a Facturación para asociar la FC">¿Ya la facturé? → Facturación</Link>
      <Link className="rounded-md px-2 py-1.5 hover:bg-zinc-100" href={`/presupuestos/${(p as PendPpto).id}`}>Abrir presupuesto</Link>
    </Mas>
  );
  const colorAlerta = (a: Alerta) => (a === "rojo" ? "rojo" : a === "ambar" ? "ambar" : "gris");

  const t = r.totales;
  // Arriba, solo lo que tiene algo; lo que está en cero va en «Al día».
  const resumen = [
    { lbl: "Para facturar", n: t.paraFacturar, sub: plata(t.paraFacturarImporte), href: "#facturar" },
    { lbl: "Sin respuesta", n: t.sinRespuesta, sub: plata(t.sinRespuestaVenta), href: "#sin-respuesta" },
    { lbl: "No ejecutados", n: t.noEjecutados, href: "#no-ejecutados" },
    { lbl: "FC sin enviar", n: t.sinEnviar, sub: plata(t.sinEnviarImporte), href: "#sin-enviar" },
    { lbl: "Por cobrar", n: t.cobranzas, sub: plata(t.cobranzasImporte), href: "#cobranzas" },
    { lbl: "Pagos a proveedores", n: t.pagos, sub: plata(t.pagosImporte), href: "#pagos", alerta: r.pagos.some((x) => x.dias < 0) },
    { lbl: "Presupuestos sin cerrar", n: t.costosSinCerrar, href: "#costos-sin-cerrar" },
    { lbl: "Compras sin asignar", n: t.comprasSinAsignar, href: "#compras" },
    { lbl: "Documentos sin terminar", n: t.documentos, href: "#documentos" },
  ];
  const conAlgo = resumen.filter((x) => x.n > 0);
  const alDia = resumen.filter((x) => !x.n).map((x) => x.lbl.toLowerCase());
  const accion = "whitespace-nowrap px-2.5 py-1 text-xs";

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center gap-3">
        <h1 className="text-xl font-semibold">Pendientes</h1>
        {sigma.cargando && <span className="text-xs text-zinc-400">leyendo Sigma…</span>}
        {!sigma.cargando && (sigma.error || !!sigma.cobradas) && (
          <span
            className={`ml-auto rounded-full border px-3 py-1 text-xs ${sigma.error ? "border-amber-200 bg-amber-50 text-amber-900" : "border-green-200 bg-green-50 text-green-800"}`}
            role="status"
            title={sigma.error}
          >
            {sigma.error ? "No se pudo leer Sigma: las FC y cobranzas se cargan a mano" : `✓ Sigma: ${sigma.cobradas} ${sigma.cobradas === 1 ? "factura cobrada se marcó sola" : "facturas cobradas se marcaron solas"}`}
          </span>
        )}
      </div>
      {aviso && (
        <p className={`rounded-lg px-3 py-2 text-sm ${aviso.ok ? "bg-green-50 text-green-800" : "bg-red-50 text-red-800"}`} role="status">{aviso.texto}</p>
      )}

      {conAlgo.length > 0 && (
        <div className="grid gap-2.5 [grid-template-columns:repeat(auto-fill,minmax(10.5rem,1fr))]">
          {conAlgo.map((x) => (
            <a key={x.lbl} href={x.href} className={`card block px-3.5 py-2.5 hover:border-zinc-300 ${x.alerta ? "border-red-200 bg-red-50/50" : ""}`}>
              <p className="text-xs text-zinc-500">{x.lbl}</p>
              <p className="mt-0.5 flex items-baseline gap-2 text-xl font-semibold tabular-nums">
                {x.n}
                {x.sub && <span className="text-xs font-medium text-zinc-500">{x.sub}</span>}
              </p>
            </a>
          ))}
        </div>
      )}
      {alDia.length > 0 && (
        <p className="text-xs text-zinc-500"><b className="font-semibold text-green-700">✓ Al día:</b> {alDia.join(" · ")}</p>
      )}

      <div className="grid items-start gap-4 xl:grid-cols-[minmax(0,1.55fr)_minmax(0,1fr)]">
        {/* Izquierda: la plata que entra */}
        <div className="min-w-0 space-y-4">
          <Seccion id="facturar" titulo="Para facturar" cuenta={t.paraFacturar} total={t.paraFacturarImporte} ayuda="Presupuestos aprobados sin número de factura">
            {r.pedirOC.length > 0 && <Sub quien="vos" titulo="Pedir la OC" />}
            {r.pedirOC.map(({ f, p, diasAprobado }) => (
              <Fila key={f.id} importe={f.importe} accion={<>{boton("Ya pedí la OC", () => ejecutar(() => registrarPedidoOC([f.id])), true)}{yaFacture(f, p)}</>}>
                <Nombre p={p} f={f} extra={diasAprobado != null ? `aprobado ${hace(diasAprobado)}` : "aprobado"} junto={<Comentario f={f} />} />
                {enSigma(f)}
              </Fila>
            ))}
            {r.esperandoOC.length > 0 && <Sub quien="cliente" titulo="Esperando la OC" />}
            {r.esperandoOC.map(({ f, p, pedidos, desdeUltimo, alerta }) => (
              <Fila key={f.id} importe={f.importe} accion={<>{boton("Volví a pedir", () => ejecutar(() => registrarPedidoOC([f.id])))}{yaFacture(f, p)}</>}>
                <Nombre
                  p={p}
                  f={f}
                  junto={
                    <>
                      <span title={pedidos.map(dd).join(" · ")}>
                        <Chip color={colorAlerta(alerta)}>
                          {pedidos.length === 1 ? `pedida ${hace(desdeUltimo)}` : `${pedidos.length} pedidos · último ${hace(desdeUltimo)}`}
                        </Chip>
                      </span>
                      <Comentario f={f} />
                    </>
                  }
                />
                {enSigma(f)}
              </Fila>
            ))}
            {r.facturar.length > 0 && <Sub quien="vos" titulo="Facturar (ya hay OC)" />}
            {r.facturar.map(({ f, p }) => (
              <Fila key={f.id} importe={f.importe} accion={<Link className={`btn ${accion}`} href={irAFacturar(f, p)}>Facturar →</Link>}>
                <Nombre p={p} f={f} extra={f.oc?.trim() && f.oc.trim() !== "-" ? `OC ${f.oc}` : "sin OC"} junto={<Comentario f={f} />} />
                {enSigma(f)}
              </Fila>
            ))}
          </Seccion>

          <Seccion id="sin-respuesta" titulo="Sin respuesta" cuenta={t.sinRespuesta} total={t.sinRespuestaVenta} ayuda="Presupuestos enviados hace 7 días o más">
            {r.sinRespuesta.map(({ p, dias, eventoEnDias }) => (
              <Fila key={p.id} importe={p.venta} accion={<Link className={`btn-sec ${accion}`} href={`/presupuestos/${p.id}`}>Abrir</Link>}>
                <Nombre
                  p={p}
                  junto={
                    <>
                      {dias != null && <Chip color={dias >= 7 ? "rojo" : "gris"}>{dias} {dias === 1 ? "día" : "días"} sin respuesta</Chip>}
                      {p.estado === "borrador" && <Chip color="gris">en borrador</Chip>}
                      {eventoEnDias != null && <Chip color="ambar">{eventoEnDias === 0 ? "el evento es hoy" : `evento en ${eventoEnDias} ${eventoEnDias === 1 ? "día" : "días"}`}</Chip>}
                    </>
                  }
                />
              </Fila>
            ))}
          </Seccion>

          <Seccion id="no-ejecutados" titulo="No ejecutados" cuenta={t.noEjecutados} ayuda="Aprobados cuyo evento o certificación ya pasó y siguen sin finalizar">
            {r.noEjecutados.map(({ p, fecha: f, diasDesdeFecha, diasAprobado }) => (
              <Fila
                key={p.id}
                accion={f ? boton("Marcar finalizado", () => ejecutar(() => cambiarEstado(p.id, "finalizado"))) : <Link className={`btn-sec ${accion}`} href={`/presupuestos/${p.id}`}>Abrir</Link>}
              >
                <Nombre
                  p={p}
                  extra={f ? `${p.fechaEvento ? "evento" : "certificación"} ${hace(diasDesdeFecha ?? 0)}` : `sin fecha · aprobado ${hace(diasAprobado ?? 0)}`}
                  junto={<Chip color={p.estado === "en_ejecucion" ? "azul" : "gris"}>{p.estado === "en_ejecucion" ? "En ejecución" : "Sin empezar"}</Chip>}
                />
              </Fila>
            ))}
          </Seccion>

          <Seccion id="sin-enviar" titulo="FC sin enviar" cuenta={t.sinEnviar} total={t.sinEnviarImporte} ayuda="Facturas con número que todavía no se le mandaron al cliente">
            {/* Agrupadas por marca (A → Z); dentro de cada una, de la más vieja a la más nueva. */}
            {porMarca(r.sinEnviar).map(([marca, items]) => (
              <Fragment key={marca}>
                {porMarca(r.sinEnviar).length > 1 && <p className="px-4 pb-1 pt-3 text-[11px] font-semibold uppercase tracking-wide text-zinc-400">{marca}</p>}
                {items.map(({ f, p, dias }) => (
                  <Fila key={f.id} importe={f.importe} accion={boton("Marcar enviada", () => ejecutar(() => marcarFcEnviada(f.id)), true)}>
                    <p className="font-medium">
                      {f.fc} · {p ? <Link href={`/presupuestos/${p.id}`} className="hover:underline">{p.titulo}</Link> : "—"}
                    </p>
                    <p className="mt-0.5 flex flex-wrap gap-x-1.5 text-xs text-zinc-500">
                      <span>{p?.codigo}{parte(f)}</span>
                      {dias != null && <span>· facturada {hace(dias)}</span>}
                      <Comentario f={f} />
                    </p>
                  </Fila>
                ))}
              </Fragment>
            ))}
          </Seccion>

          <Seccion id="cobranzas" titulo="Por cobrar" cuenta={t.cobranzas} total={t.cobranzasImporte} ayuda="Facturas enviadas que todavía no se cobraron">
            {r.cobranzas.map(({ f, p, dias, color }) => (
              <Fila
                key={f.id}
                importe={f.importe}
                accion={
                  cobrando?.id === f.id ? (
                    <span className="inline-flex flex-wrap items-center justify-end gap-1">
                      <input type="date" aria-label="Cobrada el" className="input w-36 py-0.5 text-xs" value={cobrando.fecha} max={hoy} onChange={(e) => setCobrando({ id: f.id, fecha: e.target.value })} />
                      {boton("Confirmar", () => { const fc = cobrando.fecha; setCobrando(null); ejecutar(() => marcarCobrada(f.id, fc)); }, true)}
                      {boton("✕", () => setCobrando(null))}
                    </span>
                  ) : (
                    boton("Marcar cobrada", () => setCobrando({ id: f.id, fecha: hoy }))
                  )
                }
              >
                <p className="font-medium">
                  {f.fc} · {p ? <Link href={`/presupuestos/${p.id}`} className="hover:underline">{p.titulo}</Link> : "—"}
                </p>
                <p className="mt-0.5 flex flex-wrap items-center gap-x-1.5 gap-y-1 text-xs text-zinc-500">
                  <span>{p?.cliente ?? "—"}{parte(f)}</span>
                  <Chip color={color}>{dias} {dias === 1 ? "día" : "días"}</Chip>
                  <Comentario f={f} />
                </p>
              </Fila>
            ))}
          </Seccion>
        </div>

        {/* Derecha: lo demás */}
        <div className="min-w-0 space-y-4">
          <Seccion id="pagos" titulo="Pagos a proveedores" cuenta={t.pagos} ayuda={`Cuotas vencidas o que vencen en los próximos ${DIAS_PAGO} días. «Pagada» la marca con la fecha de hoy (se puede cambiar en la factura).`}>
            {r.pagos.map(({ c, q, dias }) => (
              <Fila key={q.id} accion={boton("✓ Pagada", () => ejecutar(() => marcarCuotaPagada(q.id)))}>
                <Link href={`/compras/${c.id}`} className="font-medium hover:underline">{c.proveedor}</Link>
                <p className="mt-0.5 flex flex-wrap items-center gap-x-1.5 gap-y-1 text-xs text-zinc-500">
                  <span>cuota {q.numero} de {c.cuotas.length} · {plata(q.importe)}</span>
                  {dias < 0 ? <Chip color="rojo">vencida {hace(-dias)}</Chip> : <Chip color="ambar">{dias === 0 ? "vence hoy" : `vence en ${dias} ${dias === 1 ? "día" : "días"}`}</Chip>}
                </p>
              </Fila>
            ))}
          </Seccion>

          <Seccion id="costos-sin-cerrar" titulo="Presupuestos sin cerrar" cuenta={t.costosSinCerrar} ayuda={`Aprobados cuyo evento pasó hace más de ${DIAS_CERRAR_COSTOS} días: revisá que estén todas las facturas y cerrá los costos.`}>
            {r.costosSinCerrar.map(({ p, dias }) => (
              <Fila key={p.id} accion={<Link className={`btn-sec ${accion}`} href={`/presupuestos/${p.id}/costos`}>Ver costos</Link>}>
                <Nombre p={p} extra={`evento ${hace(dias)}`} />
              </Fila>
            ))}
          </Seccion>

          <Seccion id="compras" titulo="Compras sin asignar" cuenta={t.comprasSinAsignar} ayuda="Facturas de compra con algún ítem sin cuenta de Sigma, o con una cuenta de un área sin presupuesto. Los gastos de Agencia no aparecen acá.">
            {r.comprasSinAsignar.map((c) => (
              <Fila key={c.id} accion={<Link href={`/compras/${c.id}`} className={`btn ${accion}`}>Asignar →</Link>}>
                <p className="font-medium">{c.proveedor} <span className="text-xs font-normal text-zinc-400">{c.numero}</span></p>
                <p className="mt-0.5 text-xs text-zinc-500">{dd(c.fecha)} · {c.sinAsignar} de {c.items} {c.items === 1 ? "ítem" : "ítems"} sin asignar · {plata(c.total)}</p>
              </Fila>
            ))}
          </Seccion>

          <Seccion id="documentos" titulo="Documentos sin terminar" cuenta={t.documentos} ayuda="Documentos para el cliente que editaste y todavía no descargaste (PDF o Word)">
            {r.documentos.map(({ p, dias }) => (
              <Fila key={p.id} accion={<Link href={`/presupuestos/${p.id}/cliente`} className={`btn-sec ${accion}`}>Seguir</Link>}>
                <Nombre p={p} extra={`editado ${hace(dias)}`} />
              </Fila>
            ))}
          </Seccion>
        </div>
      </div>
    </div>
  );
}
