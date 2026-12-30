import { AyudaLinea } from "@/components/ayuda";
import Link from "next/link";
import { SelectorBuscable } from "@/components/selector-buscable";
import { PALETA_AREAS, colorDeArea } from "@/lib/colores-area";
import { Suspense } from "react";
import {
  eliminarTramo,
  guardarArea,
  guardarImpuesto,
  guardarParametros,
  guardarResponsable,
  guardarRubro,
  guardarTramo,
  agregarUsuario,
  guardarUsuario,
} from "@/app/actions";
import { CampoPesosForm } from "@/components/campo-pesos-form";
import { BotonSigma, CuentasSigma, ProbarSigma } from "@/components/configuracion-sigma";
import { decimal, pesos } from "@/lib/formato";
import { ETIQUETA_MODO, MODOS_RUBRO } from "@/lib/presupuesto-calc";
import { FormAccion } from "@/components/form-accion";
import { createClient } from "@/lib/supabase/server";
import { ordenarPorNombre } from "@/lib/opciones";

/** Pestañas: antes era una sola página larguísima. */
const PESTANAS = [
  { id: "general", titulo: "General" },
  { id: "rubros", titulo: "Rubros, áreas y markup" },
  { id: "personas", titulo: "Usuarios y responsables" },
  { id: "sigma", titulo: "Cuentas de Sigma" },
] as const;
type Pestana = (typeof PESTANAS)[number]["id"];

export default function Page({ searchParams }: PageProps<"/configuracion">) {
  return (
    <div className="space-y-4">
      <h1 className="text-xl font-semibold">Configuración</h1>
      <Suspense fallback={<p className="text-sm text-zinc-500">Cargando…</p>}>
        <ConPestana searchParams={searchParams} />
      </Suspense>
    </div>
  );
}

async function ConPestana({ searchParams }: { searchParams: Promise<Record<string, string | string[] | undefined>> }) {
  const pedido = (await searchParams).tab;
  const tab: Pestana = PESTANAS.some((x) => x.id === pedido) ? (pedido as Pestana) : "general";
  return (
    <div className="space-y-4">
      <nav className="flex gap-1 overflow-x-auto border-b border-zinc-200" aria-label="Secciones de configuración">
        {PESTANAS.map((x) => (
          <Link
            key={x.id}
            href={`/configuracion?tab=${x.id}`}
            aria-current={tab === x.id ? "page" : undefined}
            className={`-mb-px whitespace-nowrap border-b-2 px-4 py-2 text-sm font-medium ${tab === x.id ? "border-quo-500 text-quo-600" : "border-transparent text-zinc-500 hover:text-zinc-900"}`}
          >
            {x.titulo}
          </Link>
        ))}
      </nav>
      <Contenido tab={tab} />
    </div>
  );
}

const Activo = ({ valor }: { valor: boolean }) => (
  <label className="flex items-center gap-1 text-xs"><input type="checkbox" name="activo" defaultChecked={valor} /> Activo</label>
);

async function Contenido({ tab }: { tab: Pestana }) {
  const supabase = await createClient();
  const [{ data: par }, { data: impuestos }, { data: rubros }, { data: areas }, { data: responsables }, { data: tramos }, { data: usuarios }, cuentas, provSigma] = await Promise.all([
    supabase.from("parametros").select("*").maybeSingle(),
    supabase.from("impuestos_venta").select("*").order("orden"),
    supabase.from("rubros").select("*").order("orden"),
    supabase.from("areas").select("*").order("orden"),
    supabase.from("responsables").select("*").order("nombre"),
    supabase.from("markup_tramos").select("*"),
    supabase.from("usuarios").select("*").order("email"),
    supabase.from("cuentas_sigma").select("id, codigo, cuenta, subcuenta, nombre, area_id, activo").order("codigo").order("subcuenta", { nullsFirst: true }),
    supabase.from("proveedores").select("id", { count: "exact", head: true }).not("sigma_id", "is", null),
  ]);
  const sigmaConectado = !!process.env.SIGMA_TOKEN && !!process.env.SIGMA_ID_CLIENTE;
  // De la A a la Z (sin importar tildes ni mayúsculas, OTROS al final).
  ordenarPorNombre<{ nombre?: string | null; email?: string | null }>(rubros, areas, responsables, usuarios);
  // Tramos ordenados por tope (el "sin tope" al final), agrupados por área.
  const tramosDe = (areaId: string) =>
    (tramos ?? [])
      .filter((t) => t.area_id === areaId)
      .sort((a, b) => (a.hasta == null ? Infinity : Number(a.hasta)) - (b.hasta == null ? Infinity : Number(b.hasta)));
  const areaSelect = (valor: string | null) => (
    <div className="w-44">
      <SelectorBuscable name="area_id" etiqueta="Área" defaultValor={valor ?? ""} opciones={[{ valor: "", texto: "Común (todas)" }, ...(areas ?? []).map((a) => ({ valor: a.id as string, texto: a.nombre as string }))]} />
    </div>
  );

  return (
    <div className="grid gap-6 lg:grid-cols-2">
      {tab === "general" && (
      <section className="card space-y-3 lg:col-span-2">
        <h2 className="font-medium">Conexión con Sigma</h2>
        {sigmaConectado ? (
          <p className="rounded-md bg-green-50 px-3 py-2 text-sm text-green-800">
            ✅ <b>Sigma conectado</b> · cuenta {process.env.SIGMA_ID_CLIENTE}
          </p>
        ) : (
          <p className="rounded-md bg-amber-50 px-3 py-2 text-sm text-amber-900">
            ⚠ <b>Sigma no está conectado.</b> Falta cargar <code>SIGMA_ID_CLIENTE</code> y <code>SIGMA_TOKEN</code> en Vercel (Settings → Environment Variables) y hacer Redeploy.
          </p>
        )}
        {sigmaConectado && <ProbarSigma />}
      </section>
      )}

      {tab === "general" && (
      <section className="card space-y-3">
        <h2 className="font-medium">Parámetros</h2>
        <FormAccion action={guardarParametros} boton="Guardar parámetros" className="grid gap-3 sm:grid-cols-2">
          <label className="text-sm">Markup general (si el concepto no tiene)
            <input name="markup_default" type="number" step="any" min="0" defaultValue={par?.markup_default} className="input mt-1" />
          </label>
          <label className="text-sm">Margen de contribución mínimo %
            <input name="margen_minimo_pct" type="number" step="any" min="0" defaultValue={par?.margen_minimo_pct} className="input mt-1" />
          </label>
          <label className="text-sm">IVA % (vista cliente)
            <input name="iva_pct" type="number" step="any" min="0" defaultValue={par?.iva_pct} className="input mt-1" />
          </label>
        </FormAccion>
      </section>
      )}

      {tab === "general" && (
      <section className="card space-y-3">
        <div>
          <h2 className="font-medium">Impuestos sobre la venta</h2>
          <AyudaLinea texto="Se suman los activos y se descuentan de la venta para calcular la contribución." />
        </div>
        {impuestos?.map((i) => (
          <FormAccion key={i.id} action={guardarImpuesto} boton="Guardar" variante="sec" className="flex flex-wrap items-center gap-2">
            <input type="hidden" name="id" value={i.id} />
            <input name="nombre" defaultValue={i.nombre} className="input w-44" aria-label="Nombre" />
            <input name="porcentaje" type="number" step="any" min="0" defaultValue={i.porcentaje} className="input w-20" aria-label="Porcentaje" /> %
            <Activo valor={i.activo} />
          </FormAccion>
        ))}
        <FormAccion action={guardarImpuesto} boton="Agregar" className="flex flex-wrap items-center gap-2 border-t border-zinc-200 pt-3">
          <input name="nombre" placeholder="Impuesto" required className="input w-44" />
          <input name="porcentaje" type="number" step="any" min="0" placeholder="%" required className="input w-20" />
        </FormAccion>
      </section>
      )}

      {tab === "rubros" && (
      <section className="card space-y-3">
        <div>
          <h2 className="font-medium">Rubros</h2>
          <AyudaLinea texto="Sin cotizar: avisa si el rubro queda en 0 (logística, viáticos…). Revisar si se usa: avisa si tiene costo (ej. Otros). El área define en qué presupuestos aparece; “Común” aparece en todos. Cómo se cotiza define las columnas: por medida (Trade, base × altura y $/m²), por mes (Vía pública), por salidas (Plan de medios) o por unidad (Merchandising, con comparación por proveedor)." />
        </div>
        {rubros?.map((r) => (
          <FormAccion key={r.id} action={guardarRubro} boton="Guardar" variante="sec" className="flex flex-wrap items-center gap-2">
            <input type="hidden" name="id" value={r.id} />
            <input name="nombre" defaultValue={r.nombre} className="input w-44" aria-label="Nombre" />
            <input name="orden" type="number" defaultValue={r.orden} className="input w-16" aria-label="Orden" />
            {areaSelect(r.area_id)}
            <label className="flex items-center gap-1 text-xs"><input type="checkbox" name="alerta_sin_cotizar" defaultChecked={r.alerta_sin_cotizar} /> Sin cotizar</label>
            <label className="flex items-center gap-1 text-xs"><input type="checkbox" name="revisar_si_se_usa" defaultChecked={r.revisar_si_se_usa} /> Revisar si se usa</label>
            <label className="flex items-center gap-1 text-xs text-zinc-500">
              Cómo se cotiza
              <select name="modo" defaultValue={r.modo ?? (r.por_medida ? "medida" : "estandar")} className="input w-56 text-xs">
                {MODOS_RUBRO.map((m) => <option key={m} value={m}>{ETIQUETA_MODO[m]}</option>)}
              </select>
            </label>
            <Activo valor={r.activo} />
          </FormAccion>
        ))}
        <FormAccion action={guardarRubro} boton="Agregar" className="flex flex-wrap items-center gap-2 border-t border-zinc-200 pt-3">
          <input name="nombre" placeholder="Rubro nuevo" required className="input w-44" />
          <input name="orden" type="number" defaultValue={200} className="input w-16" aria-label="Orden" />
          {areaSelect(null)}
        </FormAccion>
      </section>
      )}

      {tab === "rubros" && (
      <section className="card space-y-3">
        <div>
          <h2 className="font-medium">Áreas</h2>
          <AyudaLinea texto="El prefijo arma el ID del proyecto: BTL-CCU-001. El color es el de sus etiquetas y gráficos: tocá el cuadradito para cambiarlo." />
        </div>
        {areas?.map((a) => (
          <FormAccion key={a.id} action={guardarArea} boton="Guardar" variante="sec" className="flex flex-wrap items-center gap-2">
            <input type="hidden" name="id" value={a.id} />
            <input type="color" name="color" defaultValue={colorDeArea(areas, a.id)} className="h-9 w-10 cursor-pointer rounded-md border border-zinc-300 bg-white p-1" aria-label={`Color de ${a.nombre}`} title="Color del área (etiquetas y gráficos)" />
            <input name="nombre" defaultValue={a.nombre} className="input w-44" aria-label="Nombre" />
            <input name="prefijo" defaultValue={a.prefijo} className="input w-20" aria-label="Prefijo" />
            <input name="orden" type="number" defaultValue={a.orden} className="input w-16" aria-label="Orden" />
            <label className="flex items-center gap-1 text-xs" title="Muestra el campo Fecha del evento en sus presupuestos">
              <input type="checkbox" name="con_evento" defaultChecked={a.con_evento !== false} /> Lleva fecha de evento
            </label>
            <Activo valor={a.activo} />
          </FormAccion>
        ))}
        <FormAccion action={guardarArea} boton="Agregar" className="flex flex-wrap items-center gap-2 border-t border-zinc-200 pt-3">
          <input type="color" name="color" defaultValue={PALETA_AREAS[(areas?.length ?? 0) % PALETA_AREAS.length]} className="h-9 w-10 cursor-pointer rounded-md border border-zinc-300 bg-white p-1" aria-label="Color del área nueva" title="Color del área (etiquetas y gráficos)" />
          <input name="nombre" placeholder="Área" required className="input w-44" />
          <input name="prefijo" placeholder="Prefijo" required className="input w-20" />
          <input name="orden" type="number" defaultValue={50} className="input w-16" aria-label="Orden" />
        </FormAccion>
      </section>
      )}

      {tab === "rubros" && (
      <section className="card space-y-3 lg:col-span-2">
        <div>
          <h2 className="font-medium">Markup por tramo</h2>
          <AyudaLinea texto="En las áreas con tramos, el markup de cada línea sale del costo total del presupuesto. “Hasta” incluye el monto; el tramo sin tope es para todo lo que supere el último. Si una línea tiene markup cargado a mano, ese manda. Un área sin tramos usa el markup de cada concepto." />
        </div>
        <div className="grid gap-4 md:grid-cols-2">
          {areas?.map((a) => {
            const lista = tramosDe(a.id);
            return (
              <div key={a.id} className="space-y-2 rounded-md border border-zinc-200 p-3">
                <h3 className="text-sm font-medium">{a.nombre} {!lista.length && <span className="font-normal text-zinc-500">· sin tramos</span>}</h3>
                {lista.map((t, i) => {
                  const desde = i > 0 ? lista[i - 1].hasta : null;
                  return (
                    <div key={t.id} className="flex flex-wrap items-center gap-2">
                      <FormAccion action={guardarTramo} boton="Guardar" variante="sec" className="flex flex-wrap items-center gap-2">
                        <input type="hidden" name="id" value={t.id} />
                        <input type="hidden" name="area_id" value={a.id} />
                        <span className="w-24 text-xs text-zinc-500">{desde == null ? "Desde $ 0" : `Más de ${pesos(Number(desde))}`}</span>
                        <span className="text-xs text-zinc-500">hasta</span>
                        <CampoPesosForm name="hasta" defaultValue={t.hasta == null ? null : Number(t.hasta)} placeholder="Sin tope" etiqueta="Hasta (incluido)" className="input w-36" />
                        <span className="text-xs text-zinc-500">markup ×</span>
                        <input name="markup" type="number" step="any" min="0" defaultValue={t.markup} required className="input w-20" aria-label="Markup" />
                        <span className="w-12 text-xs text-zinc-500">+{decimal(Math.round((Number(t.markup) - 1) * 100))} %</span>
                      </FormAccion>
                      <FormAccion action={eliminarTramo} boton="Quitar" variante="sec">
                        <input type="hidden" name="id" value={t.id} />
                      </FormAccion>
                    </div>
                  );
                })}
                <FormAccion action={guardarTramo} boton="Agregar tramo" className="flex flex-wrap items-center gap-2 border-t border-zinc-100 pt-2">
                  <input type="hidden" name="area_id" value={a.id} />
                  <span className="text-xs text-zinc-500">hasta</span>
                  <CampoPesosForm name="hasta" placeholder="Sin tope" etiqueta="Hasta (incluido)" className="input w-36" />
                  <span className="text-xs text-zinc-500">markup ×</span>
                  <input name="markup" type="number" step="any" min="0" required placeholder="1,6" className="input w-20" aria-label="Markup" />
                </FormAccion>
              </div>
            );
          })}
        </div>
      </section>
      )}

      {tab === "personas" && (
      <section className="card space-y-3 lg:col-span-2">
        <div>
          <h2 className="font-medium">Responsables</h2>
          <AyudaLinea texto="Aparecen en el desplegable “Responsable” del presupuesto. Destildá Activo para ocultar a alguien sin perder sus presupuestos." />
        </div>
        <div className="grid gap-2 md:grid-cols-2">
          {responsables?.map((r) => (
            <FormAccion key={r.id} action={guardarResponsable} boton="Guardar" variante="sec" className="flex flex-wrap items-center gap-2">
              <input type="hidden" name="id" value={r.id} />
              <input name="nombre" defaultValue={r.nombre} className="input w-52" aria-label="Nombre" />
              <Activo valor={r.activo} />
            </FormAccion>
          ))}
        </div>
        <FormAccion action={guardarResponsable} boton="Agregar" className="flex flex-wrap items-center gap-2 border-t border-zinc-200 pt-3">
          <input name="nombre" placeholder="Responsable nuevo" required className="input w-52" />
        </FormAccion>
      </section>
      )}

      {tab === "personas" && (
      <section className="card space-y-3 lg:col-span-2">
        <div>
          <h2 className="font-medium">Usuarios</h2>
          <AyudaLinea texto="Las personas que entran a la app. El nombre aparece como “Elaboró” en cada presupuesto; si queda vacío, se muestra el email." />
        </div>
        <div className="grid gap-2 md:grid-cols-2">
          {usuarios?.map((u) => (
            <FormAccion key={u.id} action={guardarUsuario} boton="Guardar" variante="sec" className="flex flex-wrap items-center gap-2">
              <input type="hidden" name="id" value={u.id} />
              <span className="w-56 truncate text-sm text-zinc-600" title={u.email}>{u.email}</span>
              <input name="nombre" defaultValue={u.nombre ?? ""} placeholder="Nombre" className="input w-44" aria-label={`Nombre de ${u.email}`} />
            </FormAccion>
          ))}
          {!usuarios?.length && <p className="text-sm text-zinc-500">Todavía no hay usuarios cargados (corré el SQL de la última actualización).</p>}
        </div>
        <div className="space-y-2 border-t border-zinc-200 pt-3">
          <h3 className="text-sm font-medium">Agregar usuario</h3>
          {process.env.SUPABASE_SECRET_KEY ? (
            <>
              <FormAccion action={agregarUsuario} boton="Agregar" className="flex flex-wrap items-center gap-2">
                <input name="email" type="email" required placeholder="email@quomarketing.com.ar" className="input w-64" aria-label="Email" />
                <input name="nombre" placeholder="Nombre" className="input w-44" aria-label="Nombre" />
              </FormAccion>
              <p className="text-xs text-zinc-500">
                Para entrar, la persona va a la app, escribe su email y abre el link que le llega por mail. No hace falta contraseña.
              </p>
            </>
          ) : (
            <p className="text-sm text-amber-800">
              Para agregar usuarios desde acá falta cargar la clave <b>SUPABASE_SECRET_KEY</b> en Vercel (Settings → Environment Variables).
            </p>
          )}
        </div>
      </section>
      )}

      {tab === "sigma" && (
      <section className="card space-y-3 lg:col-span-2">
        <div>
          <h2 className="font-medium">Cuentas y proveedores de Sigma (para Compras)</h2>
          <AyudaLinea texto="Los que aparecen en los desplegables de Compras. Se traen de Sigma: las cuentas que usaron en facturas de proveedores del último año y los proveedores de los últimos 2 años (van al Catálogo; los cargados a mano con el mismo nombre se unen solos). Traerlos de nuevo actualiza los nombres y suma los nuevos (no borra nada ni cambia las áreas)." />
        </div>
        {cuentas.error ? (
          <p className="text-sm text-zinc-500">Falta correr el SQL de Compras en Supabase.</p>
        ) : (
          <>
            {sigmaConectado && (
              <div className="flex flex-wrap gap-x-8 gap-y-2 rounded-md bg-zinc-50 p-3">
                <BotonSigma accion="cuentas" texto="Traer cuentas de Sigma" cargando="Trayendo cuentas…" />
                <BotonSigma accion="proveedores" texto="Traer proveedores de Sigma" cargando="Trayendo proveedores…" />
                <span className="self-center text-sm text-zinc-500">{provSigma.count ?? 0} proveedores de Sigma en el Catálogo</span>
              </div>
            )}
            <CuentasSigma cuentas={cuentas.data ?? []} areas={(areas ?? []).map((a) => ({ id: a.id, nombre: a.nombre }))} />
          </>
        )}
      </section>
      )}

      {tab === "sigma" && (
      <section className="card space-y-1 lg:col-span-2">
        <h2 className="font-medium">Proveedores</h2>
        <p className="text-sm text-zinc-500">
          Están en <Link className="underline" href="/catalogo?tab=proveedores">Catálogo › Proveedores</Link>.
        </p>
      </section>
      )}
    </div>
  );
}
