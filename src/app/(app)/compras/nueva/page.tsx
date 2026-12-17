import { Suspense } from "react";
import { EditorCompra } from "@/components/editor-compra";
import { hoy } from "@/lib/formato";
import { datosCompras } from "@/lib/servicios/compras";

export default function Page() {
  return (
    <div className="space-y-4">
      <h1 className="text-xl font-semibold">Nueva factura de compra</h1>
      <Suspense fallback={<p className="text-sm text-zinc-500">Cargando…</p>}>
        <Contenido />
      </Suspense>
    </div>
  );
}

async function Contenido() {
  const d = await datosCompras();
  if (d.error) return <p className="card text-sm text-red-700">Falta correr el SQL de Compras en Supabase ({d.error}).</p>;
  return (
    <EditorCompra
      inicial={{
        proveedor_nombre: "",
        tipo: "A",
        numero: "",
        fecha: hoy(),
        percepciones: 0,
        observaciones: null,
        items: [{ cuenta_id: null, descripcion: "", neto: 0, iva_pct: 21, presupuesto_id: null, linea_id: null }],
        cuotas: [{ numero: 1, vencimiento: null, importe: 0, pagada: false, fecha_pago: null }],
      }}
      cuentas={d.cuentas}
      areas={d.areas}
      presupuestos={d.presupuestos}
      proveedores={d.proveedores}
      lineasIniciales={{}}
    />
  );
}
