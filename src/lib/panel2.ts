/**
 * Panel nivel 2: tiempos (aprobar, facturar, cobrar), ranking de clientes, embudo, margen por rubro y proveedores
 * con más gasto. Funciones puras; la página arma los datos y el navegador filtra por área y cliente.
 */
import { diasEntre } from "@/lib/formato";
import { estaCongelado, redondear } from "@/lib/presupuesto-calc";
import { sumarMeses, type PanelFactura, type PanelPpto } from "@/lib/panel";

const promedio = (xs: number[]) => (xs.length ? Math.round(xs.reduce((s, x) => s + x, 0) / xs.length) : null);
const pct = (parte: number, total: number) => (total ? redondear((parte / total) * 100) : null);
const enVentana = (fecha: string | null | undefined, desde: string, hasta: string) => {
  const m = fecha?.slice(0, 7);
  return !!m && m >= desde && m <= hasta;
};

/** `mes` = AAAA-MM elegido; los tiempos, el ranking y el embudo miran los 3 meses que terminan ahí. */
export function calcularPanel2(pptos: PanelPpto[], facturasTodas: PanelFactura[], mes: string) {
  const desde = sumarMeses(mes, -2);
  const ids = new Set(pptos.map((p) => p.id));
  const facturas = facturasTodas.filter((f) => ids.has(f.presupuestoId));
  const porId = new Map(pptos.map((p) => [p.id, p]));
  const aprobados = pptos.filter((p) => estaCongelado(p.estado) && enVentana(p.aprobadoAt, desde, mes));

  // ---- Tiempos ----
  const diasCobro = (fs: PanelFactura[]) =>
    fs.filter((f) => f.fechaFc && f.fechaCobro).map((f) => Math.max(0, diasEntre(f.fechaFc!, f.fechaCobro!)));
  const tiempos = {
    ticketPromedio: aprobados.length ? Math.round(aprobados.reduce((s, p) => s + p.venta, 0) / aprobados.length) : null,
    diasAprobar: promedio(aprobados.filter((p) => p.fechaEnvio && p.aprobadoAt).map((p) => Math.max(0, diasEntre(p.fechaEnvio!, p.aprobadoAt!)))),
    diasFacturar: promedio(
      facturas
        .filter((f) => f.fechaFc && enVentana(f.fechaFc, desde, mes) && porId.get(f.presupuestoId)?.aprobadoAt)
        .map((f) => Math.max(0, diasEntre(porId.get(f.presupuestoId)!.aprobadoAt!, f.fechaFc!))),
    ),
    diasCobrar: promedio(diasCobro(facturas.filter((f) => enVentana(f.fechaCobro, desde, mes)))),
  };

  // ---- Ranking de clientes (y sus marcas) ----
  type Fila = { nombre: string; venta: number; contribucion: number; cantidad: number };
  const agrupar = (lista: PanelPpto[], clave: (p: PanelPpto) => string) => {
    const m = new Map<string, Fila>();
    for (const p of lista) {
      const k = clave(p);
      const f = m.get(k) ?? { nombre: k, venta: 0, contribucion: 0, cantidad: 0 };
      f.venta += p.venta;
      f.contribucion += p.contribucion;
      f.cantidad++;
      m.set(k, f);
    }
    return [...m.values()].sort((a, b) => b.venta - a.venta);
  };
  const ranking = agrupar(aprobados, (p) => p.cliente ?? "Sin cliente").map((c) => {
    const delCliente = aprobados.filter((p) => (p.cliente ?? "Sin cliente") === c.nombre);
    const idsCliente = new Set(pptos.filter((p) => (p.cliente ?? "Sin cliente") === c.nombre).map((p) => p.id));
    return {
      ...c,
      margenPct: pct(c.contribucion, c.venta),
      cobraEn: promedio(diasCobro(facturas.filter((f) => idsCliente.has(f.presupuestoId)))),
      marcas: agrupar(delCliente, (p) => p.marca ?? "Sin marca").map((m) => ({ ...m, margenPct: pct(m.contribucion, m.venta) })),
    };
  });

  // ---- Embudo: presupuestos elaborados en los 3 meses ----
  const elaborados = pptos.filter((p) => enVentana(p.fechaElaboracion, desde, mes));
  const facturasDe = (id: string) => facturas.filter((f) => f.presupuestoId === id);
  const facturado = (p: PanelPpto) => estaCongelado(p.estado) && facturasDe(p.id).length > 0 && facturasDe(p.id).every((f) => f.facturada);
  const embudo = {
    elaborados: elaborados.length,
    enviados: elaborados.filter((p) => p.estado !== "borrador" && !(p.estado === "cancelado" && !p.fechaEnvio)).length,
    aprobados: elaborados.filter((p) => estaCongelado(p.estado)).length,
    facturados: elaborados.filter(facturado).length,
    cobrados: elaborados.filter((p) => facturado(p) && facturasDe(p.id).every((f) => f.pagada)).length,
    rechazados: elaborados.filter((p) => p.estado === "rechazado").length,
    cancelados: elaborados.filter((p) => p.estado === "cancelado").length,
    sinRespuesta: elaborados.filter((p) => p.estado === "enviado").length,
  };

  // ---- Del mes: margen por rubro y proveedores con más gasto (aprobados en el mes) ----
  const delMes = pptos.filter((p) => estaCongelado(p.estado) && p.aprobadoAt?.slice(0, 7) === mes);
  const rubros = new Map<string, { nombre: string; venta: number; contribucion: number }>();
  const proveedores = new Map<string, { nombre: string; costo: number; presupuestos: Set<string> }>();
  for (const p of delMes) {
    for (const r of p.rubros ?? []) {
      const x = rubros.get(r.nombre) ?? { nombre: r.nombre, venta: 0, contribucion: 0 };
      x.venta += r.venta;
      x.contribucion += r.contribucion;
      rubros.set(r.nombre, x);
    }
    for (const pr of p.proveedores ?? []) {
      const x = proveedores.get(pr.nombre) ?? { nombre: pr.nombre, costo: 0, presupuestos: new Set<string>() };
      x.costo += pr.costo;
      x.presupuestos.add(p.id);
      proveedores.set(pr.nombre, x);
    }
  }

  return {
    tiempos,
    ranking,
    embudo,
    porRubro: [...rubros.values()]
      .filter((r) => r.venta > 0)
      .map((r) => ({ ...r, venta: redondear(r.venta), margenPct: pct(r.contribucion, r.venta) }))
      .sort((a, b) => b.venta - a.venta),
    porProveedor: [...proveedores.values()]
      .filter((p) => p.costo > 0)
      .map((p) => ({ nombre: p.nombre, costo: redondear(p.costo), presupuestos: p.presupuestos.size }))
      .sort((a, b) => b.costo - a.costo)
      .slice(0, 8),
  };
}

export type Panel2 = ReturnType<typeof calcularPanel2>;
