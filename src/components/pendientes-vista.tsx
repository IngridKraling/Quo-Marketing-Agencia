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

function Nombre({ p, f, junto }: { p: PendPpto; f?: PendFactura; junto?: ReactNode }) {
  return (
    <>
      <Link href={`/presupuestos/${p.id}`} className="font-medium hover:underline">{p.titulo}</Link>{" "}
      <span className="font-mono text-xs text-zinc-500">{p.codigo}</span>
      {junto && <span className="ml-2 inline-flex align-middle">{junto}</span>}
      <span className="block text-xs text-zinc-500">
        {[p.cliente, p.marca].filter(Boolean).join(" · ") || "—"}
        {f ? parte(f) : ""}
      </span>
    </>
  );
}

function Seccion({ titulo, cuenta, color, desc, children }: { titulo: string; cuenta: number; color: keyof typeof CHIP; desc?: string; children: ReactNode }) {
  return (
    <section className="card">
      <h2 className="flex items-center gap-2 text-base font-semibold">
        {titulo} <span className={`rounded-full px-2 text-xs font-bold ${CHIP[cuenta ? color : "gris"]}`}>{cuenta}</span>
      </h2>
      {desc ? <p className="mb-2 mt-0.5 text-xs text-zinc-500">{desc}</p> : <div className="mb-2" />}
      {cuenta ? children : <p className="text-sm text-zinc-500">Nada pendiente. 🎉</p>}
    </section>
  );
}

function Sub({ quien, titulo, desc }: { quien: "vos" | "cliente"; titulo: string; desc: string }) {
  return (
    <p className="mb-1 mt-4 flex flex-wrap items-center gap-2 text-xs font-bold uppercase tracking-wide">
      <Chip color={quien === "vos" ? "gris" : "ambar"}>{quien === "vos" ? "Te toca a vos" : "Depende del cliente"}</Chip>
      {titulo} <span className="font-normal normal-case tracking-normal text-zinc-500">· {desc}</span>
    </p>
  );
}

/** Encabezado de cada tabla: qué es cada columna. */
const Encabezado = ({ medio, accion = "Qué hacer" }: { medio: string; accion?: string }) => (
  <thead>
    <tr className="text-[11px] font-semibold uppercase tracking-wide text-zinc-500">
      <th className="px-2 pb-1 text-left">Presupuesto</th>
      <th className="px-2 pb-1 text-center">{medio}</th>
      <th className="px-2 pb-1 text-right">Importe neto</th>
      <th className="px-2 pb-1 text-right">{accion}</th>
    </tr>
  </thead>
);

const Fila = ({ children }: { children: ReactNode }) => <tr className="border-t border-zinc-100 align-middle">{children}</tr>;
const Td = ({ children, className = "" }: { children?: ReactNode; className?: string }) => <td className={`px-2 py-2 text-sm ${className}`}>{children}</td>;

/** Comentario de Facturación debajo de la factura (si tiene). */
const Comentario = ({ f }: { f: PendFactura }) =>
  f.comentarios?.trim() ? (
    <span className="ml-2 inline-block rounded bg-zinc-100 px-1.5 py-0.5 align-middle text-xs italic text-zinc-700" title="Comentario cargado en Facturación">💬 {f.comentarios}</span>
  ) : null;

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
      <span key={s.sigmaId} className="mt-1 flex flex-wrap items-center gap-2 rounded-md bg-blue-50 px-2 py-1 text-xs text-blue-900">
        🔎 En Sigma: <b>{s.fc}</b> · {fecha(s.fecha)} · {pesos(s.subtotal)}
        {boton("Usar esta", () => ejecutar(() => usarFcSigma(f.id, s.fc, s.fecha)), true)}
      </span>
    ));
  /** Lleva a esa fila de Facturación, con «Buscar en Sigma» abierto, para poner la FC si ya se facturó. */
  const yaFacture = (f: PendFactura, p: { codigo?: string | null; titulo: string }, principal = false) => (
    <Link
      className={`${principal ? "btn" : "btn-sec"} mt-1 inline-block whitespace-nowrap px-2.5 py-1 text-xs`}
      href={`/facturacion?mostrar=pendiente&q=${encodeURIComponent(p.codigo || p.titulo)}&fila=${f.id}`}
      title="Si ya está facturada en Sigma, te lleva a Facturación para asociar la FC"
    >
      {principal ? "Ir a Facturación" : "¿Ya la facturé? →"}
    </Link>
  );
  const colorAlerta = (a: Alerta) => (a === "rojo" ? "rojo" : a === "ambar" ? "ambar" : "gris");

  return (
    <div className="space-y-4">
      <h1 className="flex items-baseline gap-2 text-xl font-semibold">
        Pendientes {sigma.cargando && <span className="text-xs font-normal text-zinc-500">· leyendo Sigma…</span>}
      </h1>
      {!sigma.cargando && (sigma.error || !!sigma.cobradas) && (
        <p className={`rounded-md px-3 py-2 text-sm ${sigma.error ? "bg-amber-50 text-amber-900" : "bg-green-50 text-green-800"}`} role="status">
          {sigma.error ? `No se pudo leer Sigma (${sigma.error}). Las FC y cobranzas se cargan a mano hasta que vuelva.` : `Sigma: ${sigma.cobradas} ${sigma.cobradas === 1 ? "factura cobrada se marcó" : "facturas cobradas se marcaron"} sola${sigma.cobradas === 1 ? "" : "s"}.`}
        </p>
      )}
      {aviso && (
        <p className={`rounded-md px-3 py-2 text-sm ${aviso.ok ? "bg-green-50 text-green-800" : "bg-red-50 text-red-800"}`} role="status">{aviso.texto}</p>
      )}

      <div className="grid gap-3 sm:grid-cols-3 lg:grid-cols-5 2xl:grid-cols-9">
        {[
          { lbl: "Para facturar", n: r.totales.paraFacturar, sub: pesos(r.totales.paraFacturarImporte), href: "#facturar" },
          { lbl: "Sin respuesta", n: r.totales.sinRespuesta, sub: `${pesos(r.totales.sinRespuestaVenta)} en juego`, href: "#sin-respuesta" },
          { lbl: "No ejecutados", n: r.totales.noEjecutados, sub: "evento o certificación vencidos", href: "#no-ejecutados" },
          { lbl: "FC sin enviar", n: r.totales.sinEnviar, sub: pesos(r.totales.sinEnviarImporte), href: "#sin-enviar" },
          { lbl: "Cobranzas", n: r.totales.cobranzas, sub: `${pesos(r.totales.cobranzasImporte)} sin cobrar`, href: "#cobranzas" },
          { lbl: "Documentos sin terminar", n: r.totales.documentos, sub: "para el cliente, sin descargar", href: "#documentos" },
          { lbl: "Costos sin cerrar", n: r.totales.costosSinCerrar, sub: `evento hace más de ${DIAS_CERRAR_COSTOS} días`, href: "#costos-sin-cerrar" },
          { lbl: "Compras sin asignar", n: r.totales.comprasSinAsignar, sub: "ítems sin cuenta o sin presupuesto", href: "#compras" },
          { lbl: "Pagos a proveedores", n: r.totales.pagos, sub: `${pesos(r.totales.pagosImporte)} vencidas o por vencer`, href: "#pagos" },
        ].map((t) => (
          <a key={t.lbl} href={t.href} className="card block hover:border-zinc-400">
            <p className="text-xs text-zinc-500">{t.lbl}</p>
            <p className="text-2xl font-bold tabular-nums">{t.n}</p>
            <p className="text-xs text-zinc-500">{t.sub}</p>
          </a>
        ))}
      </div>

      {/* ---------- Para facturar ---------- */}
      <div id="facturar">
        <Seccion titulo="Para facturar" cuenta={r.totales.paraFacturar} color="ambar" desc="Presupuestos aprobados sin FC N°, separados según de quién depende el próximo paso.">
          {r.pedirOC.length > 0 && (
            <>
              <Sub quien="vos" titulo="Falta pedir la OC" desc="aprobados a los que todavía no les pediste la OC" />
              <div className="overflow-x-auto"><table className="w-full"><Encabezado medio="Aprobado" /><tbody>
                {r.pedirOC.map(({ f, p, diasAprobado }) => (
                  <Fila key={f.id}>
                    <Td><Nombre p={p} f={f} />{enSigma(f)}</Td>
                    <Td className="text-center text-zinc-600">{diasAprobado != null ? `aprobado ${hace(diasAprobado)}` : "aprobado"}<Comentario f={f} /></Td>
                    <Td className="text-right tabular-nums">{pesos(f.importe)}</Td>
                    <Td className="text-right">
                      {boton("Ya pedí la OC", () => ejecutar(() => registrarPedidoOC([f.id])), true)}
                      <span className="block">{yaFacture(f, p)}</span>
                    </Td>
                  </Fila>
                ))}
              </tbody></table></div>
            </>
          )}
          {r.esperandoOC.length > 0 && (
            <>
              <Sub quien="cliente" titulo="Esperando la OC" desc="ya la pediste y todavía no llegó" />
              <div className="overflow-x-auto"><table className="w-full"><Encabezado medio="Pedidos de OC al cliente" /><tbody>
                {r.esperandoOC.map(({ f, p, pedidos, desdePrimero, desdeUltimo, alerta }) => (
                  <Fila key={f.id}>
                    <Td><Nombre p={p} f={f} />{enSigma(f)}</Td>
                    <Td className="text-center">
                      <span className="text-sm">
                        Pedida <b>{pedidos.length} {pedidos.length === 1 ? "vez" : "veces"}</b> · última <b>{hace(desdeUltimo)}</b>{" "}
                        {alerta !== "normal" && <Chip color={colorAlerta(alerta)}>{alerta === "rojo" ? "demora del cliente" : "volver a pedir"}</Chip>}
                      </span>
                      <span className="block text-xs text-zinc-500">
                        {pedidos.map(dd).join(" · ")}
                        {pedidos.length > 1 && ` — la primera ${hace(desdePrimero)}`}
                      </span>
                      <Comentario f={f} />
                    </Td>
                    <Td className="text-right tabular-nums">{pesos(f.importe)}</Td>
                    <Td className="text-right">
                      {boton("Volví a pedir la OC", () => ejecutar(() => registrarPedidoOC([f.id])))}
                      <span className="block">{yaFacture(f, p)}</span>
                    </Td>
                  </Fila>
                ))}
              </tbody></table></div>
            </>
          )}
          {r.facturar.length > 0 && (
            <>
              <Sub quien="vos" titulo="Con OC, falta facturar" desc="el cliente ya mandó la OC" />
              <div className="overflow-x-auto"><table className="w-full"><Encabezado medio="OC del cliente" /><tbody>
                {r.facturar.map(({ f, p }) => (
                  <Fila key={f.id}>
                    <Td><Nombre p={p} f={f} />{enSigma(f)}</Td>
                    <Td className="text-center">OC <b>{f.oc}</b><Comentario f={f} /></Td>
                    <Td className="text-right tabular-nums">{pesos(f.importe)}</Td>
                    <Td className="text-right">
                      {yaFacture(f, p, true)}
                    </Td>
                  </Fila>
                ))}
              </tbody></table></div>
            </>
          )}
        </Seccion>
      </div>

      {/* ---------- Sin respuesta ---------- */}
      <div id="sin-respuesta">
        <Seccion titulo="Sin respuesta" cuenta={r.totales.sinRespuesta} color="rojo" desc="Presupuestos enviados hace 7 días o más">
          <div className="overflow-x-auto"><table className="w-full"><tbody>
            {r.sinRespuesta.map(({ p, dias, eventoEnDias }) => (
              <Fila key={p.id}>
                <Td>
                  <Nombre p={p} junto={dias != null && <Chip color={dias >= 7 ? "rojo" : "gris"}>{dias} {dias === 1 ? "día" : "días"} sin respuesta</Chip>} />
                </Td>
                <Td>
                  <span className="flex flex-wrap gap-1">
                    {p.estado === "borrador" && <Chip color="gris">en borrador</Chip>}
                    {eventoEnDias != null && <Chip color="ambar">{eventoEnDias === 0 ? "el evento es hoy" : `evento en ${eventoEnDias} ${eventoEnDias === 1 ? "día" : "días"}`}</Chip>}
                  </span>
                </Td>
                <Td className="text-right tabular-nums">{pesos(p.venta)}</Td>
                <Td className="text-right"><Link className="btn-sec whitespace-nowrap px-2.5 py-1 text-xs" href={`/presupuestos/${p.id}`}>Abrir</Link></Td>
              </Fila>
            ))}
          </tbody></table></div>
        </Seccion>
      </div>

      {/* ---------- No ejecutados ---------- */}
      <div id="no-ejecutados">
        <Seccion titulo="No ejecutados" cuenta={r.totales.noEjecutados} color="azul">
          <div className="overflow-x-auto"><table className="w-full"><tbody>
            {r.noEjecutados.map(({ p, fecha: f, diasDesdeFecha, diasAprobado }) => (
              <Fila key={p.id}>
                <Td><Nombre p={p} /></Td>
                <Td className="text-zinc-600">
                  {f ? `${p.fechaEvento ? "evento" : "certificación"} ${fecha(f)} · ${hace(diasDesdeFecha ?? 0)}` : `sin fecha de evento ni certificación · aprobado ${hace(diasAprobado ?? 0)}`}
                </Td>
                <Td><Chip color={p.estado === "en_ejecucion" ? "azul" : "gris"}>{p.estado === "en_ejecucion" ? "En ejecución" : "Sin empezar"}</Chip></Td>
                <Td className="text-right">
                  {f
                    ? boton("Marcar finalizado", () => ejecutar(() => cambiarEstado(p.id, "finalizado")))
                    : <Link className="btn-sec whitespace-nowrap px-2.5 py-1 text-xs" href={`/presupuestos/${p.id}`}>Abrir</Link>}
                </Td>
              </Fila>
            ))}
          </tbody></table></div>
        </Seccion>
      </div>

      {/* ---------- Costos sin cerrar ---------- */}
      <div id="costos-sin-cerrar">
        <Seccion titulo="Costos sin cerrar" cuenta={r.totales.costosSinCerrar} color="ambar" desc={`Presupuestos aprobados cuyo evento pasó hace más de ${DIAS_CERRAR_COSTOS} días: revisá que estén todas las facturas y cerrá los costos.`}>
          <div className="overflow-x-auto"><table className="w-full"><tbody>
            {r.costosSinCerrar.map(({ p, fecha: f, dias }) => (
              <Fila key={p.id}>
                <Td><Nombre p={p} /></Td>
                <Td className="text-zinc-600">evento {fecha(f)} · {hace(dias)}</Td>
                <Td className="text-right">
                  <Link className="btn-sec whitespace-nowrap px-2.5 py-1 text-xs" href={`/presupuestos/${p.id}/costos`}>Ver costos</Link>
                </Td>
              </Fila>
            ))}
          </tbody></table></div>
        </Seccion>
      </div>

      {/* ---------- FC sin enviar ---------- */}
      <div id="sin-enviar">
        <Seccion titulo="FC sin enviar" cuenta={r.totales.sinEnviar} color="ambar" desc="Facturas con FC N° que todavía no se le mandaron al cliente.">
          {/* Agrupadas por marca (A → Z); dentro de cada una, de la más vieja a la más nueva. */}
          <div className="overflow-x-auto"><table className="w-full"><tbody>
            {porMarca(r.sinEnviar).map(([marca, items]) => (
              <Fragment key={marca}>
                <tr>
                  <td colSpan={4} className="px-2 pb-1 pt-4 text-xs font-bold uppercase tracking-wide text-zinc-600">
                    {marca} <span className="font-normal normal-case text-zinc-500">· {items.length} {items.length === 1 ? "factura" : "facturas"} · {pesos(items.reduce((t, x) => t + x.f.importe, 0))}</span>
                  </td>
                </tr>
                {items.map(({ f, p, dias }) => (
                  <Fila key={f.id}>
                    <Td>
                      <span className="font-medium">{f.fc}</span> · {p ? <Link href={`/presupuestos/${p.id}`} className="hover:underline">{p.titulo}</Link> : "—"}
                      <span className="block text-xs text-zinc-500">{p?.codigo}{parte(f)}</span>
                    </Td>
                    <Td className="text-center text-zinc-600">{dias != null ? `facturada ${hace(dias)}` : ""}<Comentario f={f} /></Td>
                    <Td className="text-right tabular-nums">{pesos(f.importe)}</Td>
                    <Td className="text-right">{boton("Marcar enviada", () => ejecutar(() => marcarFcEnviada(f.id)), true)}</Td>
                  </Fila>
                ))}
              </Fragment>
            ))}
          </tbody></table></div>
        </Seccion>
      </div>

      {/* ---------- Cobranzas ---------- */}
      <div id="cobranzas">
        <Seccion titulo="Cobranzas" cuenta={r.totales.cobranzas} color="rojo">
          <div className="overflow-x-auto"><table className="w-full"><tbody>
            {r.cobranzas.map(({ f, p, dias, color }) => (
              <Fila key={f.id}>
                <Td>
                  <span className="font-medium">{f.fc}</span> · {p ? <Link href={`/presupuestos/${p.id}`} className="hover:underline">{p.titulo}</Link> : "—"}
                  <span className="block text-xs text-zinc-500">{p?.cliente ?? "—"}{parte(f)}</span>
                </Td>
                <Td className="text-center"><Chip color={color}>{dias} {dias === 1 ? "día" : "días"}</Chip><Comentario f={f} /></Td>
                <Td className="text-right tabular-nums">{pesos(f.importe)}</Td>
                <Td className="text-right">
                  {cobrando?.id === f.id ? (
                    <span className="inline-flex flex-wrap items-center justify-end gap-1">
                      <label className="text-xs text-zinc-500">Cobrada el
                        <input type="date" className="input ml-1 inline-block w-36 py-0.5 text-xs" value={cobrando.fecha} max={hoy} onChange={(e) => setCobrando({ id: f.id, fecha: e.target.value })} />
                      </label>
                      {boton("Confirmar", () => { const fc = cobrando.fecha; setCobrando(null); ejecutar(() => marcarCobrada(f.id, fc)); }, true)}
                      {boton("Cancelar", () => setCobrando(null))}
                    </span>
                  ) : (
                    boton("Marcar cobrada", () => setCobrando({ id: f.id, fecha: hoy }))
                  )}
                </Td>
              </Fila>
            ))}
          </tbody></table></div>
        </Seccion>
      </div>

      {/* ---------- Documentos para el cliente sin terminar ---------- */}
      <div id="documentos">
        <Seccion titulo="Documentos sin terminar" cuenta={r.totales.documentos} color="ambar" desc="Documentos para el cliente que editaste y todavía no descargaste (PDF o Word).">
          <div className="overflow-x-auto"><table className="w-full"><tbody>
            {r.documentos.map(({ p, dias }) => (
              <Fila key={p.id}>
                <Td><Nombre p={p} /></Td>
                <Td className="text-center text-zinc-600">editado {hace(dias)}</Td>
                <Td className="text-right">
                  <Link href={`/presupuestos/${p.id}/cliente`} className="btn whitespace-nowrap px-2.5 py-1 text-xs">📝 Seguir editando</Link>
                </Td>
              </Fila>
            ))}
          </tbody></table></div>
        </Seccion>
      </div>

      {/* ---------- Compras ---------- */}
      <div className="grid gap-4 xl:grid-cols-2">
        <div id="compras" className="min-w-0">
          <Seccion
            titulo="Compras sin asignar"
            cuenta={r.totales.comprasSinAsignar}
            color="ambar"
            desc="Facturas de compra con algún ítem sin cuenta de Sigma, o con una cuenta de un área sin presupuesto. Los gastos de Agencia (alquiler, bidones…) no aparecen acá."
          >
            <div className="overflow-x-auto"><table className="w-full"><tbody>
              {r.comprasSinAsignar.map((c) => (
                <Fila key={c.id}>
                  <Td>
                    <b>{c.proveedor}</b> <span className="text-xs text-zinc-500">{c.numero}</span>
                    <span className="block text-xs text-zinc-500">{dd(c.fecha)} · {c.sinAsignar} de {c.items} {c.items === 1 ? "ítem" : "ítems"} sin asignar</span>
                  </Td>
                  <Td className="text-right tabular-nums">{pesos(c.total)}</Td>
                  <Td className="text-right"><Link href={`/compras/${c.id}`} className="btn whitespace-nowrap px-2.5 py-1 text-xs">Asignar →</Link></Td>
                </Fila>
              ))}
            </tbody></table></div>
          </Seccion>
        </div>
        <div id="pagos" className="min-w-0">
          <Seccion titulo="Pagos a proveedores" cuenta={r.totales.pagos} color="rojo" desc={`Cuotas de facturas de compra vencidas o que vencen en los próximos ${DIAS_PAGO} días.`}>
            <div className="overflow-x-auto"><table className="w-full"><tbody>
              {r.pagos.map(({ c, q, dias }) => (
                <Fila key={q.id}>
                  <Td>
                    <Link href={`/compras/${c.id}`} className="font-medium hover:underline">{c.proveedor}</Link> <span className="text-xs text-zinc-500">{c.numero}</span>
                    <span className="block text-xs text-zinc-500">cuota {q.numero} de {c.cuotas.length}</span>
                  </Td>
                  <Td className="text-center">
                    {dias < 0 ? <Chip color="rojo">vencida {hace(-dias)}</Chip> : <Chip color="ambar">{dias === 0 ? "vence hoy" : `vence en ${dias} ${dias === 1 ? "día" : "días"}`}</Chip>}
                  </Td>
                  <Td className="text-right tabular-nums">{pesos(q.importe)}</Td>
                  <Td className="text-right">{boton("✓ Pagada", () => ejecutar(() => marcarCuotaPagada(q.id)))}</Td>
                </Fila>
              ))}
            </tbody></table></div>
            <p className="mt-1 text-xs text-zinc-500">&quot;Pagada&quot; la marca con la fecha de hoy (se puede cambiar en la factura).</p>
          </Seccion>
        </div>
      </div>
    </div>
  );
}
