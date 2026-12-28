import Link from "next/link";
import { guardarPersona } from "@/app/acciones-personal";
import { Buscador } from "@/components/catalogo/buscador";
import { Campo, ListaYPanel, Panel, tdClase, thClase } from "@/components/catalogo/comun";
import { FormAccion } from "@/components/form-accion";
import { coincide } from "@/lib/catalogo";
import { pesos } from "@/lib/formato";
import { conFormato, nombreSede, precioDe, SEDES, TIPOS } from "@/lib/personal";
import { listaPersonal } from "@/lib/servicios/personal";
import { Copiar, SubirDatos } from "./personas-cliente";

export async function TabPersonas({ editar, q, tipo }: { editar: string; q: string; tipo: string }) {
  const { error, personas } = await listaPersonal();
  const url = (cambios: Record<string, string>) => {
    const p = new URLSearchParams({ tab: "personas", ...(q ? { q } : {}), ...(tipo ? { tipo } : {}), ...(editar ? { editar } : {}), ...cambios });
    for (const [k, v] of [...p.entries()]) if (!v) p.delete(k);
    return `/personal?${p}`;
  };
  const visibles = personas
    .filter((p) => (!tipo || p.tipo === tipo) && coincide(q, p.nombre, p.cuil, p.cbu, p.alias, ...p.connecteam))
    // Alfabético (los inactivos al final).
    .sort((a, b) => Number(b.activo) - Number(a.activo) || a.nombre.localeCompare(b.nombre, "es"));
  const editando = editar === "nuevo" ? null : personas.find((p) => p.id === editar);
  const abierto = editar === "nuevo" || !!editando;

  const panel = abierto && (
    <Panel titulo={editando ? `Editar: ${editando.nombre}` : "Nueva persona"} cerrar={url({ editar: "" })}>
      <FormAccion key={editando?.id ?? "nuevo"} action={guardarPersona} boton={editando ? "Guardar" : "Agregar"} className="space-y-3">
        {editando && <input type="hidden" name="id" value={editando.id} />}
        <Campo etiqueta="Nombre y apellido" ayuda="Se escribe una sola vez acá; en las liquidaciones se elige de la lista.">
          <input name="nombre" defaultValue={editando?.nombre} required className="input" />
        </Campo>
        <div className="grid grid-cols-2 gap-3">
          <Campo etiqueta="Tipo">
            <select name="tipo" defaultValue={editando?.tipo ?? "ayudante"} className="input">
              {TIPOS.map((t) => (
                <option key={t.id} value={t.id}>{t.nombre}</option>
              ))}
            </select>
          </Campo>
          <Campo etiqueta="Sede">
            <select name="sede" defaultValue={editando?.sede ?? "tucuman"} className="input">
              {SEDES.map((s) => (
                <option key={s.id} value={s.id}>{s.nombre}</option>
              ))}
            </select>
          </Campo>
          <Campo etiqueta="Precio por hora" ayuda="Vacío: el general (ayudante $6.200, promotora $9.300, fijo $9.556).">
            <input name="precio_hora" inputMode="decimal" defaultValue={editando?.precio_hora ?? ""} className="input" />
          </Campo>
          <Campo etiqueta="Horas fijas por mes" ayuda="Solo para los fijos.">
            <input name="horas_fijas" inputMode="decimal" defaultValue={editando?.horas_fijas ?? ""} className="input" />
          </Campo>
        </div>
        <p className="pt-2 text-sm font-medium">Datos para pagarle</p>
        <div className="grid grid-cols-2 gap-3">
          <Campo etiqueta="CUIL">
            <input name="cuil" defaultValue={editando?.cuil ?? ""} className="input" />
          </Campo>
          <Campo etiqueta="Teléfono">
            <input name="telefono" defaultValue={editando?.telefono ?? ""} className="input" />
          </Campo>
        </div>
        <Campo etiqueta="CBU / CVU">
          <input name="cbu" defaultValue={editando?.cbu ?? ""} className="input" />
        </Campo>
        <div className="grid grid-cols-2 gap-3">
          <Campo etiqueta="Alias">
            <input name="alias" defaultValue={editando?.alias ?? ""} className="input" />
          </Campo>
          <Campo etiqueta="Titular (si no es la persona)">
            <input name="titular" defaultValue={editando?.titular ?? ""} className="input" />
          </Campo>
        </div>
        <Campo etiqueta="Nota">
          <input name="nota" defaultValue={editando?.nota ?? ""} placeholder="Ej. cuenta con deuda" className="input" />
        </Campo>
        <Campo etiqueta="Cómo figura en Connecteam" ayuda="Se completa solo al subir el reporte. Si son varios, separados por coma.">
          <input name="connecteam" defaultValue={editando?.connecteam.join(", ") ?? ""} className="input" />
        </Campo>
        {editando && (
          <label className="flex items-center gap-2 text-sm">
            <input type="checkbox" name="activo" defaultChecked={editando.activo} /> Activo (si ya no trabaja, destildalo)
          </label>
        )}
      </FormAccion>
    </Panel>
  );

  return (
    <ListaYPanel panel={panel}>
      {error && <p className="card mb-3 text-sm text-red-700">Falta correr el SQL de Personal en Supabase ({error}).</p>}
      <div className="mb-3 flex flex-wrap items-center gap-2">
        <Buscador placeholder="Buscar nombre, CUIL, CBU o alias…" />
        <div className="inline-flex overflow-hidden rounded-md border border-zinc-300 text-sm">
          {[{ id: "", nombre: "Todos" }, ...TIPOS.map((t) => ({ id: t.id, nombre: `${t.nombre}s` }))].map((t) => (
            <Link key={t.id} href={url({ tipo: t.id })} scroll={false} className={`px-3 py-1.5 ${t.id === tipo ? "bg-zinc-900 text-white" : "bg-white hover:bg-zinc-50"}`}>
              {t.nombre}
            </Link>
          ))}
        </div>
        <div className="ml-auto flex flex-wrap items-center gap-2">
          <SubirDatos />
          <Link href={url({ editar: "nuevo" })} scroll={false} className="btn">+ Nueva persona</Link>
        </div>
      </div>
      {!visibles.length && (
        <p className="card text-center text-sm text-zinc-500">
          {personas.length ? `No hay nadie${q ? ` con “${q}”` : ""}.` : "Todavía no hay nadie cargado. Subí el Excel de liquidación (hojas «Datos Ayudantes» y «Datos Promotoras») o agregalos a mano."}
        </p>
      )}
      <div className="space-y-4">
        {TIPOS.map((t) => ({ t, lista: visibles.filter((p) => p.tipo === t.id) }))
          .filter((g) => g.lista.length)
          .map(({ t, lista }) => (
            <section key={t.id}>
              <h2 className="mb-1.5 text-base font-semibold">
                {t.nombre}s <span className="text-sm font-normal text-zinc-500">({lista.length})</span>
              </h2>
              <div className="overflow-x-auto rounded-lg border border-zinc-200 bg-white">
                <table className="w-full text-sm">
                  <thead>
                    <tr>
                      <th className={thClase}>Nombre y apellido</th>
                      <th className={thClase}>Sede</th>
                      <th className={`${thClase} text-right`}>$/h</th>
                      <th className={thClase}>CUIL</th>
                      <th className={thClase}>CBU / CVU</th>
                      <th className={thClase}>Alias</th>
                      <th className={thClase}>Teléfono</th>
                      <th className={thClase}>En Connecteam</th>
                      <th className={`${thClase} w-10`} />
                    </tr>
                  </thead>
                  <tbody>
                    {lista.map((p) => {
                      const sel = p.id === editar;
                      const href = url({ editar: p.id });
                      const f = conFormato({ cuil: p.cuil, cbu: p.cbu, alias: p.alias, telefono: p.telefono });
                      return (
                        <tr key={p.id} className={`${sel ? "bg-blue-50" : "hover:bg-zinc-50"} ${p.activo ? "" : "text-zinc-400"}`}>
                          <td className={tdClase}>
                            <Link href={href} scroll={false} className="font-medium hover:underline">{p.nombre}</Link>
                            {!p.activo && <span className="ml-2 text-xs">(inactivo)</span>}
                            {p.activo && !p.cbu && !p.alias && <span className="ml-2 inline-block whitespace-nowrap rounded-full bg-amber-100 px-2 py-0.5 text-xs text-amber-800">Falta CBU</span>}
                            {p.titular && <span className="block text-xs text-zinc-500">Titular: {p.titular}</span>}
                            {p.nota && <span className="block text-xs text-zinc-500">{p.nota}</span>}
                          </td>
                          <td className={tdClase}>{nombreSede(p.sede)}</td>
                          <td className={`${tdClase} text-right`}>{pesos(precioDe(p))}</td>
                          <td className={`${tdClase} whitespace-nowrap`}>{f.cuil ?? ""}</td>
                          <td className={tdClase}>{f.cbu && <Copiar texto={f.cbu} />}</td>
                          <td className={tdClase}>{f.alias && <Copiar texto={f.alias} />}</td>
                          <td className={`${tdClase} whitespace-nowrap`}>{f.telefono ?? ""}</td>
                          <td className={`${tdClase} text-xs text-zinc-500`}>{p.connecteam.join(", ") || "—"}</td>
                          <td className={`${tdClase} text-right`}>
                            <Link href={href} scroll={false} className="px-1 text-zinc-400 hover:text-zinc-900" aria-label="Editar">✎</Link>
                          </td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              </div>
            </section>
          ))}
      </div>
    </ListaYPanel>
  );
}
