import { Suspense } from "react";
import { EditorCompra } from "@/components/editor-compra";
import { hoy } from "@/lib/formato";
import { sumarDias } from "@/lib/compras";
import { datosCompras, sigmaConectado } from "@/lib/servicios/compras";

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
  const dia = hoy();
  if (d.error) return <p className="card text-sm text-red-700">Falta correr el SQL de Compras en Supabase ({d.error}).</p>;
  return (
    <EditorCompra
      inicial={{
        proveedor_nombre: "",
        empresa: "0001",
        tipo: "FA",
        numero: "",
        fecha: dia,
        observaciones: null,
        items: [{ cuenta_id: null, descripcion: "", neto: 0, imp: "G21", presupuesto_id: null, linea_id: null }],
        cuotas: [{ numero: 1, plazo: 30, vencimiento: sumarDias(dia, 30), importe: 0, pagada: false, fecha_pago: null }],
      }}
      sigma={{ estado: "sin_enviar", enviadaAt: null, respuesta: null }}
      sigmaConectado={sigmaConectado()}
      cuentas={d.cuentas}
      areas={d.areas}
      presupuestos={d.presupuestos}
      proveedores={d.proveedores}
      lineasIniciales={{}}
    />
  );
}
