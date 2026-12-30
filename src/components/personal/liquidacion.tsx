"use client";

import { AyudaLinea } from "@/components/ayuda";
import { SelectorBuscable } from "@/components/selector-buscable";
import { useRouter } from "next/navigation";
import { useId, useMemo, useRef, useState, useTransition } from "react";
import {
  crearPeriodo,
  desmarcarPago,
  enviarFijosSigma,
  enviarLiquidacionSigma,
  guardarHorasFijas,
  guardarTrabajos,
  importarReporteConnecteam,
  marcarPagos,
  pagarFijo,
  vincularConnecteam,
} from "@/app/acciones-personal";
import type { Resultado } from "@/app/actions";
import { fecha as fechaCorta, hoy, pesos } from "@/lib/formato";
import {
  conFormato,
  CUENTAS_PAGO,
  DESTINOS,
  estadoPeriodo,
  nombreDestino,
  horasExtraFijo,
  nombreProlijo,
  proveedorHorasExtras,
  proveedorLiquidacion,
  SEDES,
  textoHoras,
  turnosDeReporte,
  type Sede,
} from "@/lib/personal";
import type { FacturaVista, FijoVista, OpcionPresupuesto, PeriodoVista } from "@/lib/servicios/personal";
import { leerXlsx } from "@/lib/xlsx-leer";

// Imputaciones sin presupuesto (en la lista, arriba de todo).
const AGENCIA = DESTINOS[1].nombre;
const destinoDeTexto = (t: string) => DESTINOS.find((d) => d.nombre === t)?.id ?? null;
const DIAS = ["Dom", "Lun", "Mar", "Mié", "Jue", "Vie", "Sáb"];
const diaCorto = (iso: string) => `${DIAS[new Date(`${iso}T12:00:00Z`).getUTCDay()]} ${iso.slice(8, 10)}`;
const leerHoras = (t: string) => {
  const n = Number(t.replace(",", ".").trim());
  return Number.isFinite(n) ? n : NaN;
};
const textoNumero = (n: number) => (Number.isFinite(n) ? String(Math.round(n * 100) / 100).replace(".", ",") : "");

/** Mensaje verde o rojo de la última acción. */
function Mensaje({ r }: { r: Resultado }) {
  if (!r) return null;
  return <span className={`text-sm ${r.ok ? "text-green-700" : "text-red-700"}`}>{r.mensaje}</span>;
}

/* ======================= Subir reporte de Connecteam ======================= */

export function SubirReporte({ sede }: { sede: Sede }) {
  const router = useRouter();
  const input = useRef<HTMLInputElement>(null);
  const [r, setR] = useState<Resultado>(null);
  const [pendiente, empezar] = useTransition();
  const subir = (archivo: File) =>
    empezar(async () => {
      setR(null);
      try {
        const turnos = turnosDeReporte(leerXlsx(new Uint8Array(await archivo.arrayBuffer())));
        const res = await importarReporteConnecteam(turnos);
        setR(res);
        if (res.ok && res.mes) router.push(`/personal?${new URLSearchParams({ tab: "ayudantes", mes: res.mes, sede })}`);
        router.refresh();
      } catch (e) {
        setR({ ok: false, mensaje: e instanceof Error ? e.message : String(e) });
      } finally {
        if (input.current) input.current.value = "";
      }
    });
  return (
    <div className="flex flex-wrap items-center gap-2">
      <Mensaje r={r} />
      <input ref={input} type="file" accept=".xlsx" className="hidden" onChange={(e) => e.target.files?.[0] && subir(e.target.files[0])} />
      <button type="button" className="btn" disabled={pendiente} onClick={() => input.current?.click()}>
        {pendiente ? "Leyendo…" : "⬆ Subir reporte de Connecteam"}
      </button>
    </div>
  );
}

/* ======================= Nombres de Connecteam sin identificar ======================= */

export function SinIdentificar({ nombres, personas, sede }: { nombres: { nombre: string; horas: number }[]; personas: { id: string; nombre: string }[]; sede: Sede }) {
  return (
    <div className="space-y-2 rounded-lg border border-amber-300 bg-amber-50 p-3">
      <p className="text-sm font-medium text-amber-900">⚠ En el reporte vinieron nombres que no están en Personas. Decí quién es cada uno (se acuerda para las próximas semanas):</p>
      {nombres.map((n) => (
        <UnNombre key={n.nombre} nombre={n.nombre} horas={n.horas} personas={personas} sede={sede} />
      ))}
    </div>
  );
}

function UnNombre({ nombre, horas, personas, sede }: { nombre: string; horas: number; personas: { id: string; nombre: string }[]; sede: Sede }) {
  const router = useRouter();
  const [eleccion, setEleccion] = useState("");
  const [nuevo, setNuevo] = useState({ nombre: nombreProlijo(nombre.replace(/\s+\d+$/, "")), tipo: "ayudante" as "ayudante" | "fijo", sede });
  const [r, setR] = useState<Resultado>(null);
  const [pendiente, empezar] = useTransition();
  const guardar = () =>
    empezar(async () => {
      const res = await vincularConnecteam({ nombre, personaId: eleccion && eleccion !== "nueva" ? eleccion : null, nueva: eleccion === "nueva" ? nuevo : undefined });
      setR(res);
      if (res?.ok) router.refresh();
    });
  return (
    <div className="flex flex-wrap items-center gap-2 text-sm">
      <span>
        <b>«{nombre}»</b> <span className="text-zinc-600">({textoHoras(horas)})</span> es
      </span>
      <div className="w-56">
        <SelectorBuscable
          etiqueta={`Quién es ${nombre}`}
          className="py-0.5"
          valor={eleccion || null}
          placeholder="— Elegir —"
          opciones={[{ valor: "nueva", texto: "+ Es una persona nueva…", fija: true }, ...personas.map((p) => ({ valor: p.id, texto: p.nombre }))]}
          onCambio={(v) => setEleccion(v ?? "")}
        />
      </div>
      {eleccion === "nueva" && (
        <>
          <input className="input py-0.5 w-52" value={nuevo.nombre} onChange={(e) => setNuevo({ ...nuevo, nombre: e.target.value })} aria-label="Nombre y apellido" placeholder="Nombre y apellido" />
          <select className="input py-0.5 w-32" value={nuevo.tipo} onChange={(e) => setNuevo({ ...nuevo, tipo: e.target.value as "ayudante" | "fijo" })} aria-label="Tipo">
            <option value="ayudante">Ayudante</option>
            <option value="fijo">Fijo</option>
          </select>
          <select className="input py-0.5 w-32" value={nuevo.sede} onChange={(e) => setNuevo({ ...nuevo, sede: e.target.value as Sede })} aria-label="Sede">
            {SEDES.map((s) => (
              <option key={s.id} value={s.id}>{s.nombre}</option>
            ))}
          </select>
        </>
      )}
      <button type="button" className="btn-sec" disabled={!eleccion || pendiente} onClick={guardar}>
        {pendiente ? "Guardando…" : "Guardar"}
      </button>
      <Mensaje r={r} />
    </div>
  );
}

export function EmpezarPeriodo({ clase, sede, desde }: { clase: "ayudantes" | "promotoras"; sede: Sede; desde: string }) {
  const router = useRouter();
  const [r, setR] = useState<Resultado>(null);
  const [pendiente, empezar] = useTransition();
  return (
    <span className="flex items-center gap-2">
      <button
        type="button"
        className="btn"
        disabled={pendiente}
        onClick={() =>
          empezar(async () => {
            const res = await crearPeriodo(clase, sede, desde);
            setR(res);
            if (res?.ok) router.refresh();
          })
        }
      >
        Empezar a cargar
      </button>
      <Mensaje r={r} />
    </span>
  );
}

/* ======================= Marcar pagado ======================= */

function FormPago({ titulo, onGuardar, onCancelar }: { titulo: string; onGuardar: (fecha: string, con: string) => Promise<Resultado>; onCancelar: () => void }) {
  const [fecha, setFecha] = useState(hoy());
  const [con, setCon] = useState<string>(CUENTAS_PAGO[0]);
  const [otra, setOtra] = useState("");
  const [r, setR] = useState<Resultado>(null);
  const [pendiente, empezar] = useTransition();
  const cuenta = con === "otra" ? otra.trim() : con;
  return (
    <div className="space-y-2 rounded-lg border border-zinc-300 bg-white p-3 shadow-md">
      <p className="text-sm font-semibold">{titulo}</p>
      <div className="flex flex-wrap items-center gap-2 text-sm">
        <label className="flex items-center gap-1">
          Fecha <input type="date" className="input py-0.5 w-40" value={fecha} onChange={(e) => setFecha(e.target.value)} />
        </label>
        <label className="flex items-center gap-1">
          Pagado con
          <select className="input py-0.5 w-64" value={con} onChange={(e) => setCon(e.target.value)}>
            {CUENTAS_PAGO.map((c) => (
              <option key={c} value={c}>{c}</option>
            ))}
            <option value="otra">Otra…</option>
          </select>
        </label>
        {con === "otra" && <input className="input py-0.5 w-56" value={otra} onChange={(e) => setOtra(e.target.value)} placeholder="Ej. EFECTIVO (CAJA)" aria-label="Con qué se pagó" />}
      </div>
      <div className="flex flex-wrap items-center gap-2">
        <button
          type="button"
          className="btn"
          disabled={pendiente || !fecha || !cuenta}
          onClick={() =>
            empezar(async () => {
              const res = await onGuardar(fecha, cuenta);
              setR(res);
              if (res?.ok) onCancelar();
            })
          }
        >
          {pendiente ? "Guardando…" : "Guardar pago"}
        </button>
        <button type="button" className="btn-sec" onClick={onCancelar}>Cancelar</button>
        <Mensaje r={r} />
      </div>
    </div>
  );
}

const ChipPago = ({ pagado, importe }: { pagado: boolean; importe: number }) =>
  pagado ? (
    <span className="whitespace-nowrap rounded-md border border-emerald-200 bg-emerald-50 px-2 py-0.5 font-semibold text-emerald-800">✓ Pagado {pesos(importe)}</span>
  ) : (
    <span className="whitespace-nowrap rounded-md border border-orange-200 bg-orange-50 px-2 py-0.5 font-semibold text-orange-800">A pagar {pesos(importe)}</span>
  );

/* ======================= Copiar datos de pago ======================= */

/** Lo que se copia para transferir: el CBU, o el alias si no tiene CBU. */
export function cuentaPago(banco?: { cbu: string | null; alias: string | null } | null): { texto: string; etiqueta: string } | null {
  const f = conFormato({ cbu: banco?.cbu ?? null, alias: banco?.alias ?? null });
  if (f.cbu) return { texto: f.cbu, etiqueta: "CBU" };
  if (f.alias) return { texto: f.alias, etiqueta: "alias" };
  return null;
}

function CopiarPago({ banco }: { banco?: { cbu: string | null; alias: string | null } | null }) {
  const [ok, setOk] = useState(false);
  const cuenta = cuentaPago(banco);
  if (!cuenta) return <span className="rounded bg-amber-100 px-1.5 text-xs text-amber-800">Falta CBU</span>;
  const { texto, etiqueta } = cuenta;
  return (
    <button
      type="button"
      className="rounded border border-zinc-200 px-1.5 text-xs text-zinc-500 hover:bg-zinc-50 hover:text-zinc-900"
      title={`Copiar ${etiqueta}: ${texto}`}
      onClick={async () => {
        try {
          await navigator.clipboard.writeText(texto);
          setOk(true);
          setTimeout(() => setOk(false), 1500);
        } catch {
          /* sin permiso para copiar */
        }
      }}
    >
      {ok ? "✓ Copiado" : `📋 Copiar ${etiqueta}`}
    </button>
  );
}

/* ======================= Una semana / quincena ======================= */

type Fila = { key: number; persona_id: string; detalle: string; horas: string; presupuesto: string; cliente: string };

export function Periodo({
  periodo,
  personas,
  presupuestos,
  clientes,
  sigma,
}: {
  periodo: PeriodoVista;
  personas: { id: string; nombre: string }[];
  presupuestos: OpcionPresupuesto[];
  clientes: { id: string; nombre: string }[];
  sigma: boolean;
}) {
  const router = useRouter();
  const listaId = useId();
  const esAyudantes = periodo.clase === "ayudantes";
  const textoPresu = useMemo(() => new Map(presupuestos.map((p) => [p.id, `${p.codigo} · ${p.titulo}`])), [presupuestos]);
  const idPresu = useMemo(() => new Map(presupuestos.map((p) => [`${p.codigo} · ${p.titulo}`, p.id])), [presupuestos]);
  // Ordenadas por nombre de la persona (A → Z).
  const nombreDe = (id: string) => periodo.personas.find((x) => x.id === id)?.nombre ?? "";
  const desdeServidor = () =>
    [...periodo.trabajos].sort((a, b) => nombreDe(a.persona_id).localeCompare(nombreDe(b.persona_id), "es")).map((t, i) => ({
      key: i,
      persona_id: t.persona_id,
      detalle: t.detalle,
      horas: textoNumero(t.horas),
      presupuesto: t.presupuesto_id ? (textoPresu.get(t.presupuesto_id) ?? "") : nombreDestino(t.destino),
      cliente: t.cliente_id ?? "",
    }));
  const [filas, setFilas] = useState<Fila[]>(desdeServidor);
  const [base, setBase] = useState(() => JSON.stringify(desdeServidor()));
  const sig = useRef(1000);
  const [abierto, setAbierto] = useState(true);
  const [r, setR] = useState<Resultado>(null);
  const [pagando, setPagando] = useState<string[] | null>(null);
  const [tipo, setTipo] = useState(periodo.factura?.tipo ?? "FC");
  const [imp, setImp] = useState<"EXE" | "NGR">("EXE");
  const [pendiente, empezar] = useTransition();

  // Si cambió en el servidor (otra persona, o después de guardar), se toma lo nuevo mientras no haya cambios sin guardar.
  const servidor = JSON.stringify(desdeServidor());
  const sucio = JSON.stringify(filas) !== base;
  if (!sucio && servidor !== base) {
    setBase(servidor);
    setFilas(JSON.parse(servidor));
  }

  const enviada = periodo.factura?.estado === "enviada";
  // null = sin presupuesto (activaciones o agencia); undefined = no coincide con nada de la lista.
  const presuDe = (f: Fila) => (destinoDeTexto(f.presupuesto) ? null : (idPresu.get(f.presupuesto) ?? undefined));
  const clienteDe = (f: Fila) => (destinoDeTexto(f.presupuesto) === "activaciones" ? f.cliente || null : null);
  const validas = filas.map((f) => ({ persona_id: f.persona_id, horas: leerHoras(f.horas) || 0, presupuesto_id: presuDe(f) ?? null, destino: destinoDeTexto(f.presupuesto), cliente_id: clienteDe(f) }));
  const nombres = new Map([...personas, ...periodo.personas].map((p) => [p.id, p.nombre]));
  const personasPeriodo = esAyudantes
    ? periodo.personas
    : [...new Set(filas.map((f) => f.persona_id).filter(Boolean))].map(
        (id) => periodo.personas.find((p) => p.id === id) ?? { id, nombre: nombres.get(id) ?? "", precio: 0, fichadas: null, pago: null, turnos: [] },
      );
  // Las promotoras nuevas en la quincena: el precio lo trae el servidor después de guardar; mientras, el general.
  const e = estadoPeriodo(
    personasPeriodo.map((p) => ({ ...p, precio: p.precio || 9300 })),
    validas,
  );
  const errores = filas.some((f) => presuDe(f) === undefined || (destinoDeTexto(f.presupuesto) === "activaciones" && !f.cliente) || !Number.isFinite(leerHoras(f.horas || "0")) || !f.persona_id);

  const set = (key: number, cambio: Partial<Fila>) => setFilas((fs) => fs.map((f) => (f.key === key ? { ...f, ...cambio } : f)));
  const agregar = (persona_id: string, horas = "") => setFilas((fs) => [...fs, { key: sig.current++, persona_id, detalle: "", horas, presupuesto: "", cliente: "" }]);
  const quitar = (key: number) => setFilas((fs) => fs.filter((f) => f.key !== key));

  const guardar = () =>
    empezar(async () => {
      const res = await guardarTrabajos(
        periodo.id,
        filas.map((f) => ({ persona_id: f.persona_id, detalle: f.detalle, horas: leerHoras(f.horas || "0"), presupuesto_id: presuDe(f) ?? null, destino: destinoDeTexto(f.presupuesto), cliente_id: clienteDe(f) })),
      );
      setR(res);
      if (res?.ok) {
        setBase(JSON.stringify(filas));
        router.refresh();
      }
    });
  const enviar = () =>
    empezar(async () => {
      const res = await enviarLiquidacionSigma(periodo.id, tipo, imp);
      setR(res);
      router.refresh();
    });
  const quitarPago = (personaId: string) =>
    empezar(async () => {
      setR(await desmarcarPago(periodo.id, personaId));
      router.refresh();
    });

  const filasDe = (personaId: string) => filas.filter((f) => f.persona_id === personaId);
  const pendientesDePago = e.porPersona.filter((p) => !p.fijo && !p.pagado && p.importe > 0);
  const porCuenta = new Map<string, number>();
  for (const p of e.porPersona) if (p.pagado) porCuenta.set(p.pago?.con ?? "—", (porCuenta.get(p.pago?.con ?? "—") ?? 0) + p.importe);
  const proveedor = proveedorLiquidacion(periodo.clase === "ayudantes" ? "ayudantes" : "promotoras", periodo.sede);
  const bloqueado = enviada;

  const inputTrabajo = (f: Fila) => (
    <>
      <td className="td py-1">
        <input className="input py-0.5 min-w-48" value={f.detalle} disabled={bloqueado} onChange={(ev) => set(f.key, { detalle: ev.target.value })} placeholder="Qué hizo" aria-label="Detalle" />
      </td>
      <td className="td py-1 w-24">
        <input
          className={`input py-0.5 text-right ${Number.isFinite(leerHoras(f.horas || "0")) ? "" : "border-red-500"}`}
          inputMode="decimal"
          value={f.horas}
          disabled={bloqueado}
          onChange={(ev) => set(f.key, { horas: ev.target.value })}
          aria-label="Horas"
        />
      </td>
      <td className="td py-1 w-[30rem]">
        <div className="flex gap-1">
          <input
            className={`input py-0.5 min-w-0 flex-1 ${presuDe(f) === undefined ? "border-red-500" : ""}`}
            list={listaId}
            value={f.presupuesto}
            disabled={bloqueado}
            onChange={(ev) => set(f.key, { presupuesto: ev.target.value })}
            onFocus={(ev) => ev.target.select()}
            placeholder="Presupuesto o Agencia (interno)"
            aria-label="Imputación"
          />
          {destinoDeTexto(f.presupuesto) === "activaciones" && (
            <div className="w-44 shrink-0">
              <SelectorBuscable
                etiqueta="Cliente de la activación"
                className={`py-0.5 ${f.cliente ? "border-blue-400 bg-blue-50" : "border-red-500"}`}
                valor={f.cliente || null}
                disabled={bloqueado}
                placeholder="¿Qué cliente?"
                opciones={clientes.map((c) => ({ valor: c.id, texto: c.nombre }))}
                onCambio={(v) => set(f.key, { cliente: v ?? "" })}
              />
            </div>
          )}
        </div>
      </td>
      <td className="td py-1 w-8 text-right">
        {!bloqueado && (
          <button type="button" className="text-zinc-400 hover:text-red-700" onClick={() => quitar(f.key)} aria-label="Quitar fila">✕</button>
        )}
      </td>
    </>
  );

  return (
    <section className="rounded-lg border border-zinc-400 bg-white">
      <datalist id={listaId}>
        <option value={AGENCIA} />
        {presupuestos.map((p) => (
          <option key={p.id} value={`${p.codigo} · ${p.titulo}`} />
        ))}
      </datalist>
      <button type="button" className="flex w-full flex-wrap items-center gap-2 px-4 py-3 text-left" onClick={() => setAbierto(!abierto)} aria-expanded={abierto}>
        <b className="text-base">{periodo.titulo}</b>
        {esAyudantes &&
          (e.faltanImputar > 0 ? (
            <span className="rounded-full bg-amber-100 px-2 py-0.5 text-xs font-medium text-amber-900">⚠ Faltan imputar {textoHoras(e.faltanImputar)}</span>
          ) : (
            e.total > 0 && <span className="rounded-full bg-emerald-100 px-2 py-0.5 text-xs font-medium text-emerald-800">✓ Todo imputado</span>
          ))}
        {enviada && <span className="rounded-full bg-blue-100 px-2 py-0.5 text-xs text-blue-800">Factura {periodo.factura?.numero} enviada a Sigma</span>}
        <span className="ml-auto text-zinc-500">{abierto ? "▾" : "▸"}</span>
      </button>

      {abierto && (
        <div className="space-y-3 px-4 pb-4">
          {esAyudantes ? (
            <>
              {!periodo.personas.length && <p className="text-sm text-zinc-500">Nadie de esta sede fichó en esta semana.</p>}
              {e.porPersona.map((p) => {
                const pv = periodo.personas.find((x) => x.id === p.id)!;
                return (
                  <div key={p.id} className="overflow-hidden rounded-lg border border-zinc-200">
                    <div className="flex flex-wrap items-center gap-2 border-b border-zinc-200 bg-zinc-50 px-3 py-1.5">
                      <b>{p.nombre}</b>
                      {p.fijo && <span className="rounded-full bg-zinc-200 px-2 py-0.5 text-xs">Fijo</span>}
                      <span className="text-sm text-zinc-900">
                        Fichó <b>{textoHoras(p.fichadas ?? 0)}</b> · {pesos(p.precio)}/h
                      </span>
                      <span className="ml-auto flex flex-wrap items-center gap-2 text-sm">
                        {p.falta > 0 ? (
                          <span className="font-semibold text-amber-700">⚠ Faltan imputar {textoHoras(p.falta)}</span>
                        ) : p.falta < 0 ? (
                          <span className="font-semibold text-red-700">Imputaste {textoHoras(-p.falta)} de más</span>
                        ) : (
                          <span className="font-semibold text-emerald-700">✓ Todo imputado</span>
                        )}
                        {p.fijo ? (
                          <span className="whitespace-nowrap rounded-md border border-zinc-200 bg-zinc-50 px-2 py-0.5 text-zinc-600">Se paga a fin de mes</span>
                        ) : (
                          <ChipPago pagado={p.pagado} importe={p.importe} />
                        )}
                      </span>
                    </div>
                    {pv.turnos.length > 0 && (
                      <div className="space-y-0.5 border-b border-zinc-100 bg-zinc-50/50 px-3 py-2 text-xs text-zinc-700">
                        <div className="flex flex-wrap gap-x-4 gap-y-0.5">
                          {pv.turnos.map((t, i) => (
                            <span key={i}>
                              {diaCorto(t.fecha)} · {t.entrada}–{t.salida} · {textoHoras(t.horas)}
                            </span>
                          ))}
                        </div>
                        {pv.turnos
                          .filter((t) => t.nota)
                          .map((t, i) => (
                            <p key={i} className="italic text-zinc-500">
                              Nota ({diaCorto(t.fecha)}): «{t.nota}»
                            </p>
                          ))}
                      </div>
                    )}
                    <div className="overflow-x-auto">
                      <table className="w-full">
                        <thead>
                          <tr>
                            <th className="th py-1 py-1">Detalle (qué hizo)</th>
                            <th className="th py-1 py-1">Horas</th>
                            <th className="th py-1 py-1">Imputación</th>
                            <th className="th py-1 py-1" />
                          </tr>
                        </thead>
                        <tbody>
                          {filasDe(p.id).map((f) => (
                            <tr key={f.key}>{inputTrabajo(f)}</tr>
                          ))}
                        </tbody>
                      </table>
                    </div>
                    {!bloqueado && (
                      <button type="button" className="px-3 py-1 text-sm text-zinc-500 hover:text-zinc-900" onClick={() => agregar(p.id, p.falta > 0 ? textoNumero(p.falta) : "")}>
                        + Agregar trabajo
                      </button>
                    )}
                  </div>
                );
              })}
            </>
          ) : (
            <div className="overflow-x-auto rounded-lg border border-zinc-200">
              <table className="w-full">
                <thead>
                  <tr>
                    <th className="th py-1 py-1">Promotora</th>
                    <th className="th py-1 py-1">Evento / detalle</th>
                    <th className="th py-1 py-1">Horas</th>
                    <th className="th py-1 py-1">Imputación</th>
                    <th className="th py-1 py-1" />
                  </tr>
                </thead>
                <tbody>
                  {filas.map((f) => (
                    <tr key={f.key}>
                      <td className="td py-1 w-56">
                        <SelectorBuscable
                          etiqueta="Promotora"
                          className={`py-0.5 ${f.persona_id ? "" : "border-red-500"}`}
                          valor={f.persona_id || null}
                          disabled={bloqueado}
                          placeholder="— Elegir —"
                          opciones={[
                            ...personas.map((p) => ({ valor: p.id, texto: p.nombre })),
                            ...(f.persona_id && !personas.some((p) => p.id === f.persona_id) ? [{ valor: f.persona_id, texto: nombres.get(f.persona_id) ?? "" }] : []),
                          ]}
                          onCambio={(v) => set(f.key, { persona_id: v ?? "" })}
                        />
                      </td>
                      {inputTrabajo(f)}
                    </tr>
                  ))}
                </tbody>
              </table>
              {!bloqueado && (
                <button type="button" className="px-3 py-1 text-sm text-zinc-500 hover:text-zinc-900" onClick={() => agregar("")}>
                  + Agregar fila
                </button>
              )}
              {!personas.length && <p className="px-3 pb-2 text-xs text-amber-700">No hay promotoras de esta sede en Personas: cargalas en la pestaña «Personas y datos bancarios».</p>}
            </div>
          )}

          {!bloqueado && (
            <div className="sticky bottom-2 z-10 flex flex-wrap items-center gap-3">
              <button type="button" className="btn" disabled={!sucio || pendiente || errores} onClick={guardar}>
                {pendiente ? "Guardando…" : sucio ? "Guardar cambios" : "Guardado"}
              </button>
              {errores && <span className="text-sm text-red-700">Revisá lo marcado en rojo (la imputación se elige de la lista).</span>}
              <Mensaje r={r} />
            </div>
          )}

          <div className="space-y-2">
            <h3 className="font-medium">Resumen {esAyudantes ? "de la semana" : "de la quincena"}</h3>
            <div className="overflow-x-auto rounded-lg border border-zinc-200">
              <table className="w-full">
                <thead>
                  <tr>
                    <th className="th py-1 py-1">Persona</th>
                    <th className="th py-1 text-right">Horas</th>
                    <th className="th py-1 text-right">$/h</th>
                    <th className="th py-1 text-right">A pagar</th>
                    <th className="th py-1 py-1">Pago</th>
                    <th className="th py-1 py-1">Pagado con</th>
                  </tr>
                </thead>
                <tbody>
                  {e.porPersona.filter((p) => !p.fijo).map((p) => (
                    <tr key={p.id}>
                      <td className="td py-1">
                        <span className="flex items-center gap-2">
                          {p.nombre}
                          <CopiarPago banco={periodo.personas.find((x) => x.id === p.id)?.banco} />
                        </span>
                      </td>
                      <td className="td py-1 text-right">{textoHoras(p.horas)}</td>
                      <td className="td py-1 text-right">{pesos(p.precio)}</td>
                      <td className="td py-1 text-right">
                        <span className={`rounded-md border px-2 py-0.5 font-semibold ${p.pagado ? "border-emerald-200 bg-emerald-50 text-emerald-800" : "border-orange-200 bg-orange-50 text-orange-800"}`}>{pesos(p.importe)}</span>
                      </td>
                      <td className="td py-1 whitespace-nowrap">
                        {p.pagado ? (
                          <span className="flex items-center gap-2">
                            <span className="rounded-full bg-emerald-100 px-2 py-0.5 text-xs text-emerald-800">Pagado {fechaCorta(p.pago?.fecha)}</span>
                            <button type="button" className="text-xs text-zinc-400 hover:text-red-700" onClick={() => quitarPago(p.id)} disabled={pendiente}>quitar</button>
                          </span>
                        ) : (
                          p.importe > 0 && (
                            <button type="button" className="rounded-full bg-amber-100 px-2 py-0.5 text-xs text-amber-900 hover:bg-amber-200 disabled:opacity-50" disabled={sucio} onClick={() => setPagando([p.id])}>
                              Marcar pagado ▾
                            </button>
                          )
                        )}
                      </td>
                      <td className="td py-1">{p.pagado ? <b>{p.pago?.con}</b> : "—"}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
            {sucio && <p className="text-xs text-zinc-500">Guardá los cambios para poder marcar pagos o mandar la factura.</p>}
            {!sucio && pendientesDePago.length > 1 && !pagando && (
              <button type="button" className="btn-sec" onClick={() => setPagando(pendientesDePago.map((p) => p.id))}>
                Pagar a todos los pendientes juntos ({pesos(pendientesDePago.reduce((s, p) => s + p.importe, 0))})
              </button>
            )}
            {pagando && (
              <FormPago
                titulo={
                  pagando.length === 1
                    ? `Marcar pagado · ${nombres.get(pagando[0])} · ${pesos(e.porPersona.find((p) => p.id === pagando[0])?.importe ?? 0)}`
                    : `Marcar pagados ${pagando.length} · ${pesos(e.porPersona.filter((p) => pagando.includes(p.id)).reduce((s, p) => s + p.importe, 0))}`
                }
                onCancelar={() => setPagando(null)}
                onGuardar={async (fecha, con) => {
                  const res = await marcarPagos(periodo.id, e.porPersona.filter((p) => pagando.includes(p.id)).map((p) => ({ persona_id: p.id, importe: p.importe })), fecha, con);
                  if (res?.ok) router.refresh();
                  return res;
                }}
              />
            )}
          </div>

          <div className="grid gap-4 lg:grid-cols-2">
            <div className="space-y-3 rounded-lg border border-zinc-200 p-3 lg:col-start-2">
              {e.faltaPagar > 0 || e.total === 0 ? (
                <div className="flex items-center gap-3 rounded-lg bg-orange-600 px-4 py-2 text-white">
                  <span>Falta pagar {esAyudantes ? "de la semana" : "de la quincena"}</span>
                  <b className="ml-auto text-xl">{pesos(e.faltaPagar)}</b>
                </div>
              ) : (
                <div className="flex items-center gap-3 rounded-lg bg-emerald-600 px-4 py-2 text-white">
                  <span>✓ Total pagado</span>
                  <b className="ml-auto text-xl">{pesos(e.total)}</b>
                </div>
              )}
              {e.pagado > 0 && e.faltaPagar > 0 && (
                <p className="text-xs text-zinc-500">
                  Pagado {pesos(e.pagado)} de {pesos(e.total)}.
                </p>
              )}
              {porCuenta.size > 0 && (
                <div className="rounded-md border border-zinc-200 px-3 py-2 text-sm">
                  <p>
                    <b>Cómo se pagó</b> <span className="text-zinc-500">(para dar de baja la factura en Sigma)</span>
                  </p>
                  {[...porCuenta.entries()].map(([c, m]) => (
                    <p key={c} className="flex justify-between gap-2">
                      <span>{c}</span>
                      <b>{pesos(m)}</b>
                    </p>
                  ))}
                  {e.faltaPagar > 0 && (
                    <p className="flex justify-between gap-2 text-orange-800">
                      <span>Falta pagar</span>
                      <b>{pesos(e.faltaPagar)}</b>
                    </p>
                  )}
                </div>
              )}

              <div className="space-y-2 text-sm">
                <p>
                  <b>Factura para Sigma</b> <span className="text-zinc-500">· empresa 0003 · {proveedor}</span>
                </p>
                {periodo.factura ? (
                  <p className="flex flex-wrap items-center gap-2">
                    <span>Nº {periodo.factura.numero}</span>
                    <b>{pesos(periodo.factura.total)}</b>
                    {periodo.factura.estado === "enviada" ? (
                      <span className="rounded-full bg-blue-100 px-2 py-0.5 text-xs text-blue-800">Enviada</span>
                    ) : periodo.factura.estado === "error" ? (
                      <span className="rounded-full bg-red-100 px-2 py-0.5 text-xs text-red-800">Sigma no la aceptó</span>
                    ) : (
                      <span className="rounded-full bg-zinc-100 px-2 py-0.5 text-xs text-zinc-700">Sin enviar</span>
                    )}
                  </p>
                ) : (
                  <p className="text-zinc-500">El número se pone solo al mandarla (el año y el que sigue).</p>
                )}
                {periodo.factura?.estado === "error" && periodo.factura.respuesta && <p className="text-xs text-red-700">Sigma dijo: {periodo.factura.respuesta}</p>}
                {!enviada && (
                  <div className="flex flex-wrap items-center gap-2">
                    <select className="input py-0.5 w-28" value={tipo} onChange={(ev) => setTipo(ev.target.value)} aria-label="Tipo de factura">
                      <option value="FA">Factura A</option>
                      <option value="FB">Factura B</option>
                      <option value="FC">Factura C</option>
                    </select>
                    <select className="input py-0.5 w-40" value={imp} onChange={(ev) => setImp(ev.target.value as "EXE" | "NGR")} aria-label="IVA">
                      <option value="EXE">EXE · exento</option>
                      <option value="NGR">NGR · no gravado</option>
                    </select>
                    <button type="button" className="btn" disabled={pendiente || sucio || e.faltanImputar > 0 || e.total <= 0 || !sigma} onClick={enviar}>
                      {pendiente ? "Mandando…" : "Enviar factura a Sigma"}
                    </button>
                  </div>
                )}
                {!enviada && sucio && <p className="text-xs font-medium text-orange-700">Primero tocá «Guardar cambios» (arriba, en la tabla de horas) y después mandala.</p>}
                {!enviada && e.faltanImputar > 0 && <p className="text-xs text-zinc-500">Se puede mandar cuando no falten horas por imputar.</p>}
                {!sigma && <p className="text-xs text-zinc-500">Sigma no está conectado.</p>}
                {enviada && <p className="text-xs text-zinc-500">Ya está en Sigma: si hay que corregir algo, se corrige en Sigma.</p>}
              </div>
            </div>
          </div>
        </div>
      )}
    </section>
  );
}

/* ======================= Fijos ======================= */

export function Fijos({ fijos, sede, mes, factura, sigma }: { fijos: FijoVista[]; sede: Sede; mes: string; factura: FacturaVista | null; sigma: boolean }) {
  const router = useRouter();
  const [tipo, setTipo] = useState(factura?.tipo ?? "FC");
  const [imp, setImp] = useState<"EXE" | "NGR">("EXE");
  const importeDe = (f: FijoVista) =>
    f.pago?.fecha && f.pago.importe != null ? f.pago.importe : Math.round(horasExtraFijo(f.fijas ?? 0, f.trabajadas) * f.precio * 100) / 100;
  const extras = fijos.filter((f) => f.fijas != null).map((f) => ({ persona_id: f.id, importe: importeDe(f) }));
  const totalExtras = extras.reduce((s, x) => s + x.importe, 0);
  const enviada = factura?.estado === "enviada";
  const enviar = () =>
    empezar(async () => {
      const res = await enviarFijosSigma(sede, mes, tipo, imp, extras);
      setR(res);
      router.refresh();
    });
  const [pagando, setPagando] = useState<string | null>(null);
  const [r, setR] = useState<Resultado>(null);
  const [pendiente, empezar] = useTransition();
  const guardarFijas = (id: string, texto: string) =>
    empezar(async () => {
      const n = texto.trim() === "" ? null : leerHoras(texto);
      if (n != null && !Number.isFinite(n)) return setR({ ok: false, mensaje: "Revisá las horas" });
      const res = await guardarHorasFijas(sede, mes, id, n);
      setR(res);
      if (res?.ok) router.refresh();
    });
  return (
    <section className="card space-y-2">
      <div className="flex flex-wrap items-center gap-2">
        <h2 className="font-medium">Fijos del mes</h2>
        <span className="text-sm text-zinc-500">A fin de mes se pagan las horas trabajadas de más. Sus horas se reparten en cada semana, como las de los ayudantes.</span>
        <Mensaje r={r} />
      </div>
      <div className="overflow-x-auto">
        <table className="w-full">
          <thead>
            <tr>
              <th className="th py-1 py-1">Persona</th>
              <th className="th py-1 text-right">Horas fijas</th>
              <th className="th py-1 text-right">Trabajadas</th>
              <th className="th py-1 text-right">De más</th>
              <th className="th py-1 text-right">$/h</th>
              <th className="th py-1 text-right">A pagar</th>
              <th className="th py-1 py-1">Pago</th>
            </tr>
          </thead>
          <tbody>
            {fijos.map((f) => {
              const extra = horasExtraFijo(f.fijas ?? 0, f.trabajadas);
              const pagado = !!f.pago?.fecha;
              const importe = pagado && f.pago?.importe != null ? f.pago.importe : Math.round(extra * f.precio * 100) / 100;
              return (
                <tr key={f.id}>
                  <td className="td py-1">{f.nombre}</td>
                  <td className="td py-1 w-28 text-right">
                    <input
                      className="input py-0.5 text-right"
                      inputMode="decimal"
                      defaultValue={f.fijas == null ? "" : textoNumero(f.fijas)}
                      placeholder="—"
                      onBlur={(ev) => ev.target.value !== (f.fijas == null ? "" : textoNumero(f.fijas)) && guardarFijas(f.id, ev.target.value)}
                      aria-label={`Horas fijas de ${f.nombre}`}
                      disabled={pendiente}
                    />
                  </td>
                  <td className="td py-1 text-right">{textoHoras(f.trabajadas)}</td>
                  <td className="td py-1 text-right">{f.fijas == null ? "—" : textoHoras(extra)}</td>
                  <td className="td py-1 text-right">{pesos(f.precio)}</td>
                  <td className="td py-1 text-right">
                    <span className={`rounded-md border px-2 py-0.5 font-semibold ${pagado ? "border-emerald-200 bg-emerald-50 text-emerald-800" : "border-orange-200 bg-orange-50 text-orange-800"}`}>{pesos(importe)}</span>
                  </td>
                  <td className="td py-1 whitespace-nowrap">
                    {pagado ? (
                      <span className="rounded-full bg-emerald-100 px-2 py-0.5 text-xs text-emerald-800">
                        Pagado {fechaCorta(f.pago?.fecha)} · {f.pago?.con}
                      </span>
                    ) : (
                      importe > 0 && (
                        <button type="button" className="rounded-full bg-amber-100 px-2 py-0.5 text-xs text-amber-900 hover:bg-amber-200" onClick={() => setPagando(f.id)}>
                          Marcar pagado ▾
                        </button>
                      )
                    )}
                  </td>
                </tr>
              );
            })}
          </tbody>
        </table>
      </div>
      {pagando && (
        <FormPago
          titulo={`Marcar pagado · ${fijos.find((f) => f.id === pagando)?.nombre}`}
          onCancelar={() => setPagando(null)}
          onGuardar={async (fecha, con) => {
            const f = fijos.find((x) => x.id === pagando)!;
            const res = await pagarFijo(sede, mes, f.id, Math.round(horasExtraFijo(f.fijas ?? 0, f.trabajadas) * f.precio * 100) / 100, fecha, con);
            if (res?.ok) router.refresh();
            return res;
          }}
        />
      )}
      <div className="space-y-2 border-t border-zinc-100 pt-3 text-sm">
        <p>
          <b>Factura de horas extras para Sigma</b> <span className="text-zinc-500">· empresa 0003 · {proveedorHorasExtras(sede)}</span>
        </p>
        <AyudaLinea texto="El total de horas de más del mes, repartido entre los presupuestos según las horas que imputaron en las semanas." />
        {factura && (
          <p className="flex flex-wrap items-center gap-2">
            <span>Nº {factura.numero}</span>
            <b>{pesos(factura.total)}</b>
            {factura.estado === "enviada" ? (
              <span className="rounded-full bg-blue-100 px-2 py-0.5 text-xs text-blue-800">Enviada</span>
            ) : factura.estado === "error" ? (
              <span className="rounded-full bg-red-100 px-2 py-0.5 text-xs text-red-800">Sigma no la aceptó</span>
            ) : (
              <span className="rounded-full bg-zinc-100 px-2 py-0.5 text-xs text-zinc-700">Sin enviar</span>
            )}
          </p>
        )}
        {factura?.estado === "error" && factura.respuesta && <p className="text-xs text-red-700">Sigma dijo: {factura.respuesta}</p>}
        {!enviada && (
          <div className="flex flex-wrap items-center gap-2">
            <select className="input py-0.5 w-28" value={tipo} onChange={(ev) => setTipo(ev.target.value)} aria-label="Tipo de factura">
              <option value="FA">Factura A</option>
              <option value="FB">Factura B</option>
              <option value="FC">Factura C</option>
            </select>
            <select className="input py-0.5 w-40" value={imp} onChange={(ev) => setImp(ev.target.value as "EXE" | "NGR")} aria-label="IVA">
              <option value="EXE">EXE · exento</option>
              <option value="NGR">NGR · no gravado</option>
            </select>
            <button type="button" className="btn" disabled={pendiente || totalExtras <= 0 || !sigma} onClick={enviar}>
              {pendiente ? "Mandando…" : `Enviar factura a Sigma (${pesos(totalExtras)})`}
            </button>
          </div>
        )}
        {!sigma && <p className="text-xs text-zinc-500">Sigma no está conectado.</p>}
      </div>
    </section>
  );
}
