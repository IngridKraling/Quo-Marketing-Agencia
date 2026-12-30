import Link from "next/link";
import type { ReactNode } from "react";
import { fecha, pesos } from "@/lib/formato";
import { tramoDias, type FilaCliente, type FilaProveedor, type Tramo } from "@/lib/sigma/cuentas";
import type { datosCuentas } from "@/lib/servicios/cuentas";
import { CruceSigma, OcultarProveedor } from "./cuentas-cliente";
import { AyudaLinea } from "@/components/ayuda";

const CHIP: Record<Tramo | "gris", string> = {
  verde: "bg-green-100 text-green-800",
  ambar: "bg-amber-100 text-amber-900",
  rojo: "bg-red-100 text-red-800",
  gris: "bg-zinc-100 text-zinc-700",
};
const Chip = ({ color, children }: { color: keyof typeof CHIP; children: ReactNode }) => (
  <span className={`inline-block whitespace-nowrap rounded-full px-2 py-0.5 text-xs font-semibold ${CHIP[color]}`}>{children}</span>
);
const Tarjeta = ({ lbl, valor, sub, color = "" }: { lbl: string; valor: number; sub: string; color?: string }) => (
  <div className="card">
    <p className="text-xs text-zinc-500">{lbl}</p>
    <p className={`text-2xl font-bold tabular-nums ${color}`}>{pesos(valor)}</p>
    <p className="text-xs text-zinc-500">{sub}</p>
  </div>
);
const dias = (n: number) => `${n} ${n === 1 ? "día" : "días"}`;

export function CuentasVista({ tab, d }: { tab: "clientes" | "proveedores"; d: Awaited<ReturnType<typeof datosCuentas>> }) {
  const c = d.clientes;
  const p = d.proveedores;
  return (
    <div className="space-y-4">
      <h1 className="flex items-baseline gap-2 text-xl font-semibold">
        Cuentas <span className="text-xs font-normal text-zinc-500">· leído de Sigma ahora</span>
      </h1>
      <CruceSigma />
      <div className="inline-flex overflow-hidden rounded-md border border-zinc-300 text-sm">
        {[
          { id: "clientes", nombre: "Clientes (me deben)" },
          { id: "proveedores", nombre: "Proveedores (les debo)" },
        ].map((t) => (
          <Link key={t.id} href={`/cuentas?tab=${t.id}`} scroll={false} className={`px-3 py-1.5 ${t.id === tab ? "bg-zinc-900 text-white" : "bg-white hover:bg-zinc-50"}`}>
            {t.nombre}
          </Link>
        ))}
      </div>

      {tab === "clientes" ? (
        <>
          <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
            <Tarjeta lbl="Te deben en total" valor={c.total} sub={`${c.cantidad} ${c.cantidad === 1 ? "factura" : "facturas"} · ${c.filas.length} ${c.filas.length === 1 ? "cliente" : "clientes"}`} />
            <Tarjeta lbl="Menos de 30 días" valor={c.verde} sub="al día" />
            <Tarjeta lbl="30 a 45 días" valor={c.ambar} sub="reclamar" color="text-amber-700" />
            <Tarjeta lbl="Más de 45 días" valor={c.rojo} sub="atrasadas" color="text-red-700" />
          </div>
          <section className="card">
            <Encabezado cols={["Cliente", "Facturas", "La más vieja", "Saldo"]} />
            {c.filas.map((f) => <Cliente key={f.clienteId} f={f} />)}
            {!c.filas.length && <p className="py-4 text-sm text-zinc-500">Nadie te debe nada. 🎉</p>}
            <AyudaLinea texto="Facturas de la agencia sin cobrar en Sigma. Los días se cuentan desde la fecha de la factura. Cuando des de baja la cobranza en Sigma, desaparece de acá y se marca cobrada en Facturación." className="mt-2" />
          </section>
        </>
      ) : (
        <>
          <div className="grid gap-3 sm:grid-cols-3">
            <Tarjeta lbl="Les debés en total" valor={p.total} sub={`${p.cantidad} ${p.cantidad === 1 ? "factura" : "facturas"} · ${p.filas.length} ${p.filas.length === 1 ? "proveedor" : "proveedores"}`} />
            <Tarjeta lbl="Vencido" valor={p.vencido} sub="ya pasó el vencimiento" color="text-red-700" />
            <Tarjeta lbl="Vence esta semana" valor={p.estaSemana} sub="próximos 7 días" color="text-amber-700" />
          </div>
          <section className="card">
            <Encabezado cols={["Proveedor", "Facturas", "Vencido", "Saldo"]} />
            {p.filas.map((f) => <Proveedor key={f.proveedorId} f={f} />)}
            {!p.filas.length && <p className="py-4 text-sm text-zinc-500">No le debés nada a nadie. 🎉</p>}
            <p className="mt-2 text-xs text-zinc-500">
              Facturas de compra con saldo en Sigma (empresas 0001 y 0003), solo de la agencia: los proveedores de mercadería no aparecen. Si alguno no es de la agencia, tocá «No es de la agencia». Cuando des de baja un pago en Sigma, la cuota se marca pagada sola en Compras.
            </p>
          </section>
          {p.ocultos.length > 0 && (
            <details className="card">
              <summary className="cursor-pointer text-sm text-zinc-600">Ocultos: no son de la agencia ({p.ocultos.length})</summary>
              <div className="mt-2 divide-y divide-zinc-100">
                {p.ocultos.map((f) => (
                  <div key={f.proveedorId} className="flex items-center justify-between gap-2 py-1.5 text-sm">
                    <span>{f.nombre} <span className="text-zinc-500">· {pesos(f.saldo)}</span></span>
                    <OcultarProveedor sigmaId={f.proveedorId} fuera={false} />
                  </div>
                ))}
              </div>
            </details>
          )}
        </>
      )}
    </div>
  );
}

const fila = "grid grid-cols-[1fr_5rem_7rem_9rem_1.5rem] items-center gap-2 px-2";
function Encabezado({ cols }: { cols: string[] }) {
  return (
    <div className={`${fila} border-b border-zinc-200 py-2 text-xs font-medium uppercase tracking-wide text-zinc-500`}>
      <span>{cols[0]}</span>
      <span className="text-right">{cols[1]}</span>
      <span className="text-right">{cols[2]}</span>
      <span className="text-right">{cols[3]}</span>
      <span />
    </div>
  );
}

function Cliente({ f }: { f: FilaCliente }) {
  return (
    <details className="group border-b border-zinc-100">
      <summary className={`${fila} cursor-pointer list-none py-2 hover:bg-zinc-50 group-open:bg-zinc-50`}>
        <span className="font-medium">{f.nombre}</span>
        <span className="text-right">{f.facturas.length}</span>
        <span className="text-right"><Chip color={tramoDias(f.masVieja)}>{dias(f.masVieja)}</Chip></span>
        <span className="text-right font-semibold tabular-nums">{pesos(f.saldo)}</span>
        <span className="text-zinc-400 group-open:rotate-90">▸</span>
      </summary>
      <div className="overflow-x-auto px-3 pb-3">
        <table className="w-full text-xs">
          <thead>
            <tr><th className="th">FC</th><th className="th">Fecha</th><th className="th">Presupuesto</th><th className="th text-right">Total</th><th className="th text-right">Saldo</th><th className="th text-right">Días</th></tr>
          </thead>
          <tbody>
            {f.facturas.map((x) => (
              <tr key={x.sigmaId}>
                <td className="td whitespace-nowrap">{x.fc}</td>
                <td className="td">{fecha(x.fecha)}</td>
                <td className="td">
                  {x.presupuesto ? (
                    <Link href={`/presupuestos/${x.presupuesto.id}`} className="text-blue-700 hover:underline">{[x.presupuesto.codigo, x.presupuesto.titulo].filter(Boolean).join(" · ")}</Link>
                  ) : (
                    <span className="text-zinc-400">— (no está en la app)</span>
                  )}
                </td>
                <td className="td text-right tabular-nums">{pesos(x.total)}</td>
                <td className="td text-right tabular-nums">{pesos(x.saldo)}</td>
                <td className="td text-right"><Chip color={tramoDias(x.dias)}>{x.dias}</Chip></td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </details>
  );
}

function Proveedor({ f }: { f: FilaProveedor }) {
  return (
    <details className="group border-b border-zinc-100">
      <summary className={`${fila} cursor-pointer list-none py-2 hover:bg-zinc-50 group-open:bg-zinc-50`}>
        <span className="font-medium">{f.nombre}</span>
        <span className="text-right">{f.facturas.length}</span>
        <span className={`text-right tabular-nums ${f.vencido > 0 ? "text-red-700" : "text-zinc-400"}`}>{f.vencido > 0 ? pesos(f.vencido) : "—"}</span>
        <span className="text-right font-semibold tabular-nums">{pesos(f.saldo)}</span>
        <span className="text-zinc-400 group-open:rotate-90">▸</span>
      </summary>
      <div className="overflow-x-auto px-3 pb-3">
        <table className="w-full text-xs">
          <thead>
            <tr><th className="th">Comprobante</th><th className="th">Empresa</th><th className="th">Fecha</th><th className="th">Vence</th><th className="th text-right">Total</th><th className="th text-right">Saldo</th></tr>
          </thead>
          <tbody>
            {f.facturas.map((x) => (
              <tr key={x.sigmaId}>
                <td className="td whitespace-nowrap">{x.comprobante}</td>
                <td className="td">{x.empresa}</td>
                <td className="td">{fecha(x.fecha)}</td>
                <td className="td">
                  {fecha(x.vence)}{" "}
                  {x.diasVencida != null && x.diasVencida > 0 && <Chip color={tramoDias(x.diasVencida + 30)}>vencida hace {dias(x.diasVencida)}</Chip>}
                </td>
                <td className="td text-right tabular-nums">{pesos(x.total)}</td>
                <td className="td text-right tabular-nums">{pesos(x.saldo)}</td>
              </tr>
            ))}
          </tbody>
        </table>
        <div className="mt-2 text-right"><OcultarProveedor sigmaId={f.proveedorId} fuera /></div>
      </div>
    </details>
  );
}
