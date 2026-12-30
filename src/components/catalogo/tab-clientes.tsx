import Link from "next/link";
import { guardarCliente, guardarDatosFiscales, guardarGrupoCliente, guardarMarca, sincronizarClientes } from "@/app/actions";
import { FormAccion } from "@/components/form-accion";
import { coincide, urlCatalogo, type Estado } from "@/lib/catalogo";
import { ordenarPorNombre } from "@/lib/opciones";
import { createClient } from "@/lib/supabase/server";
import { Buscador } from "./buscador";
import { Campo, Lapiz, ListaYPanel, Panel, tdClase, thClase } from "./comun";
import { AyudaLinea } from "@/components/ayuda";

type Cliente = {
  id: string;
  nombre: string;
  codigo: string | null;
  numero_documento: string | null;
  email: string | null;
  activo: boolean;
  sigma_cliente_id?: string | number | null;
  sigma_tipo_iva?: number | null;
  sigma_condicion_venta?: string | null;
  /** Razón social de Sigma que pertenece a un cliente de la agencia (ej. Gemsa → ROMAR). */
  grupo_id?: string | null;
};
type Marca = { id: string; cliente_id: string; nombre: string; activo: boolean };

export async function TabClientes({ estado }: { estado: Estado }) {
  const supabase = await createClient();
  const [{ data: clientes }, { data: marcas }] = await Promise.all([
    supabase.from("clientes").select("*").order("nombre"),
    supabase.from("marcas").select("*").order("nombre"),
  ]);
  return <VistaClientes estado={estado} clientes={(clientes ?? []) as Cliente[]} marcas={(marcas ?? []) as Marca[]} sigma={!!process.env.SIGMA_TOKEN} />;
}

/** La pantalla (sin la carga de datos). */
export function VistaClientes({ estado, clientes, marcas, sigma }: { estado: Estado; clientes: Cliente[]; marcas: Marca[]; sigma: boolean }) {
  ordenarPorNombre<{ nombre?: string | null; email?: string | null }>(clientes, marcas);
  const marcasDe = (id: string) => marcas.filter((m) => m.cliente_id === id);
  const visibles = clientes
    .filter((c) => coincide(estado.q, c.nombre, c.codigo, c.numero_documento, ...marcasDe(c.id).map((m) => m.nombre)))
    .sort((a, b) => Number(b.activo) - Number(a.activo));
  const editando = estado.editar === "nuevo" ? null : clientes.find((c) => c.id === estado.editar);
  // Clientes de la agencia (los que tienen código): los que se eligen al armar un presupuesto.
  const deLaAgencia = clientes.filter((c) => c.codigo);
  const nombreDe = new Map(clientes.map((c) => [c.id, c.nombre]));
  const razonesDe = (id: string) => clientes.filter((c) => c.grupo_id === id);
  const abierto = estado.editar === "nuevo" || !!editando;

  const panel = abierto && (
    <Panel titulo={editando ? `Editar: ${editando.nombre}` : "Nuevo cliente"} cerrar={urlCatalogo(estado, { editar: "" })}>
      <FormAccion key={editando?.id ?? "nuevo"} action={guardarCliente} boton={editando ? "Guardar" : "Agregar"} className="space-y-3">
        {editando && <input type="hidden" name="id" value={editando.id} />}
        <Campo etiqueta="Nombre">
          <input name="nombre" defaultValue={editando?.nombre} required className="input" />
        </Campo>
        <div className="grid grid-cols-2 gap-3">
          <Campo etiqueta="Código" ayuda="Va en el ID: BTL-CCU-001.">
            <input name="codigo" defaultValue={editando?.codigo ?? ""} required placeholder="Ej. CCU" className="input uppercase" />
          </Campo>
          <Campo etiqueta="CUIT">
            <input name="numero_documento" defaultValue={editando?.numero_documento ?? ""} className="input" />
          </Campo>
        </div>
        <Campo etiqueta="Email">
          <input name="email" type="email" defaultValue={editando?.email ?? ""} className="input" />
        </Campo>
        {editando && <label className="flex items-center gap-2 text-sm"><input type="checkbox" name="activo" defaultChecked={editando.activo} /> Activo</label>}
      </FormAccion>

      {editando && (
        <div className="space-y-2 border-t border-zinc-100 pt-3">
          <p className="text-sm font-medium">Marcas</p>
          <p className="text-xs text-zinc-400">Aparecen en “Marca / cliente real”. “OTROS” ya está siempre, no hace falta cargarla.</p>
          {marcasDe(editando.id).map((m) => (
            <FormAccion key={m.id} action={guardarMarca} boton="Guardar" variante="sec" className={`flex flex-wrap items-center gap-2 ${m.activo ? "" : "opacity-60"}`}>
              <input type="hidden" name="id" value={m.id} />
              <input type="hidden" name="cliente_id" value={editando.id} />
              <input name="nombre" defaultValue={m.nombre} required className="input min-w-0 flex-1" aria-label="Marca" />
              <label className="flex items-center gap-1 text-xs"><input type="checkbox" name="activo" defaultChecked={m.activo} /> Activa</label>
            </FormAccion>
          ))}
          <FormAccion action={guardarMarca} boton="+ Agregar" variante="sec" className="flex items-center gap-2">
            <input type="hidden" name="cliente_id" value={editando.id} />
            <input name="nombre" required placeholder="Marca nueva" className="input min-w-0 flex-1" aria-label="Marca nueva" />
          </FormAccion>
        </div>
      )}

      {editando?.sigma_cliente_id && !editando.codigo && (
        <FormAccion action={guardarGrupoCliente} boton="Guardar" variante="sec" className="space-y-2 border-t border-zinc-100 pt-3">
          <p className="text-sm font-medium">¿De qué cliente de la agencia es esta razón social?</p>
          <AyudaLinea texto="Ej. Gemsa Automotores es de ROMAR. Así «Buscar en Sigma», Cuentas corrientes y la facturación lo reconocen dentro de ese cliente." />
          <input type="hidden" name="id" value={editando.id} />
          <select name="grupo_id" defaultValue={editando.grupo_id ?? ""} className="input">
            <option value="">— Ninguno —</option>
            {deLaAgencia.map((c) => <option key={c.id} value={c.id}>{c.nombre} ({c.codigo})</option>)}
          </select>
        </FormAccion>
      )}
      {editando?.codigo && razonesDe(editando.id).length > 0 && (
        <div className="space-y-1 border-t border-zinc-100 pt-3 text-sm">
          <p className="font-medium">Razones sociales en Sigma</p>
          <ul className="list-disc pl-5 text-xs text-zinc-600">
            {[...(editando.sigma_cliente_id ? [editando] : []), ...razonesDe(editando.id)].map((r) => <li key={r.id}>{r.nombre} <span className="text-zinc-400">({r.sigma_cliente_id})</span></li>)}
          </ul>
        </div>
      )}

      {sigma && editando?.sigma_cliente_id && (
        <FormAccion action={guardarDatosFiscales} boton="Guardar datos Sigma" variante="sec" className="space-y-2 border-t border-zinc-100 pt-3">
          <p className="text-sm font-medium">Sigma <span className="font-normal text-zinc-500">({editando.sigma_cliente_id})</span></p>
          <input type="hidden" name="id" value={editando.id} />
          <div className="grid grid-cols-2 gap-3">
            <Campo etiqueta="Tipo IVA">
              <input name="sigma_tipo_iva" type="number" defaultValue={editando.sigma_tipo_iva ?? ""} className="input" />
            </Campo>
            <Campo etiqueta="Cond. venta">
              <input name="sigma_condicion_venta" defaultValue={editando.sigma_condicion_venta ?? ""} className="input" />
            </Campo>
          </div>
        </FormAccion>
      )}
    </Panel>
  );

  return (
    <ListaYPanel panel={panel}>
      <div className="mb-3 flex flex-wrap items-center gap-2">
        <Buscador placeholder="Buscar cliente o marca…" />
        <div className="ml-auto flex flex-wrap items-center gap-2">
          {sigma && <FormAccion action={sincronizarClientes} boton="Sincronizar desde Sigma" variante="sec" />}
          <Link href={urlCatalogo(estado, { editar: "nuevo" })} scroll={false} className="btn">
            + Nuevo cliente
          </Link>
        </div>
      </div>
      <div className="overflow-x-auto rounded-lg border border-zinc-200 bg-white">
        <table className="w-full text-sm">
          <thead>
            <tr>
              <th className={thClase}>Cliente</th>
              <th className={thClase}>Código</th>
              <th className={thClase}>CUIT</th>
              <th className={thClase}>Marcas</th>
              <th className={`${thClase} w-10`} />
            </tr>
          </thead>
          <tbody>
            {visibles.map((c) => {
              const href = urlCatalogo(estado, { editar: c.id });
              const sel = c.id === estado.editar;
              const ms = marcasDe(c.id).filter((m) => m.activo);
              return (
                <tr key={c.id} className={`${sel ? "bg-blue-50" : "hover:bg-zinc-50"} ${c.activo ? "" : "text-zinc-400"}`}>
                  <td className={tdClase}>
                    <Link href={href} scroll={false} className="hover:underline">{c.nombre}</Link>
                    {!c.activo && <span className="ml-2 text-xs">(inactivo)</span>}
                    {c.grupo_id && <span className="ml-2 text-xs text-zinc-500">→ de {nombreDe.get(c.grupo_id) ?? "otro cliente"}</span>}
                  </td>
                  <td className={`${tdClase} font-mono text-xs`}>{c.codigo}</td>
                  <td className={`${tdClase} whitespace-nowrap text-zinc-500`}>{c.numero_documento || "—"}</td>
                  <td className={tdClase}>
                    <div className="flex flex-wrap gap-1">
                      {ms.length ? ms.map((m) => <span key={m.id} className="rounded-full bg-zinc-100 px-2 py-0.5 text-xs text-zinc-700">{m.nombre}</span>) : <span className="text-zinc-400">—</span>}
                    </div>
                  </td>
                  <td className={`${tdClase} text-right`}><Lapiz href={href} activo={sel} /></td>
                </tr>
              );
            })}
            {!visibles.length && (
              <tr>
                <td colSpan={5} className="px-3 py-6 text-center text-zinc-500">No hay clientes{estado.q ? ` con “${estado.q}”` : ""}.</td>
              </tr>
            )}
          </tbody>
        </table>
      </div>
    </ListaYPanel>
  );
}
