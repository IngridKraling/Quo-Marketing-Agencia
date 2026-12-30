import { Suspense } from "react";
import { facturarPresupuesto } from "@/app/actions";
import { FormAccion } from "@/components/form-accion";
import { hoy, PRIMER_DIA } from "@/lib/formato";
import { Ayuda } from "@/components/ayuda";

export default function Page({ params }: PageProps<"/presupuestos/[id]/facturar">) {
  return (
    <div className="max-w-xl space-y-4">
      <h1 className="flex items-center gap-2 text-xl font-semibold">Facturar en Sigma <Ayuda texto="Se envía a Sigma con el total del presupuesto como un ítem de servicio. El número de comprobante (y el CAE, si ya lo tenés) son los de AFIP." /></h1>
      <Suspense>
        <Formulario params={params} />
      </Suspense>
    </div>
  );
}

async function Formulario({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  return (
    <FormAccion action={facturarPresupuesto} boton="Enviar a Sigma" className="card space-y-3">
      <input type="hidden" name="presupuesto_id" value={id} />
      <label className="block text-sm">Fecha<input type="date" min={PRIMER_DIA} name="fecha" required defaultValue={hoy()} className="input mt-1" /></label>
      <label className="block text-sm">Número de comprobante<input name="numero_comprobante" required className="input mt-1" placeholder="00000123" /></label>
      <div className="grid gap-3 sm:grid-cols-2">
        <label className="block text-sm">CAE (opcional)<input name="cae_numero" className="input mt-1" /></label>
        <label className="block text-sm">Vencimiento CAE<input type="date" min={PRIMER_DIA} name="cae_vencimiento" className="input mt-1" /></label>
      </div>
      <label className="block text-sm">Observación<input name="observacion" maxLength={200} className="input mt-1" /></label>
    </FormAccion>
  );
}
