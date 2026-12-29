"use client";

import { useEffect, useRef, useState, type ReactNode } from "react";
import { borrarDocumentoCliente, cambiarEstado, guardarDocumentoCliente, terminarDocumentoCliente } from "@/app/actions";
import { useRouter } from "next/navigation";

const FUENTES = ["Arial", "Calibri", "Georgia", "Times New Roman", "Verdana", "Courier New"];
const TAMANOS = [8, 9, 10, 11, 12, 14, 16, 18, 20, 24, 28, 36];

/** Saca lo peligroso de un HTML pegado o guardado (scripts, eventos, links javascript:). */
function limpiar(html: string): string {
  const doc = new DOMParser().parseFromString(`<div>${html}</div>`, "text/html");
  doc.querySelectorAll("script, style, iframe, object, embed, link, meta, form, input, button").forEach((e) => e.remove());
  doc.querySelectorAll("*").forEach((e) => {
    for (const a of [...e.attributes]) {
      if (/^on/i.test(a.name) || /^\s*javascript:/i.test(a.value)) e.removeAttribute(a.name);
    }
  });
  return doc.body.firstElementChild?.innerHTML ?? "";
}

type Estado = "guardado" | "guardando" | "error" | null;

/** La carta para el cliente, editable como un Word. Se guarda sola; al descargarla deja de estar pendiente. */
export function DocumentoCliente({
  presupuestoId,
  original,
  guardado,
  firma,
  firmaGuardada,
  editable,
  nombreArchivo,
  mail,
}: {
  presupuestoId: string;
  /** El documento armado con los datos del presupuesto. */
  original: string;
  /** Lo editado y guardado antes (si hay). */
  guardado: string | null;
  firma: string;
  firmaGuardada: string | null;
  /** Las versiones viejas se ven pero no se editan. */
  editable: boolean;
  nombreArchivo: string;
  /** Para «Enviar por mail»: mail del cliente, asunto y si el presupuesto todavía es borrador (pasa a Enviado). */
  mail?: { para: string; asunto: string; borrador: boolean };
}) {
  const router = useRouter();
  const [verMail, setVerMail] = useState(false);
  const [para, setPara] = useState(mail?.para ?? "");
  const [asunto, setAsunto] = useState(mail?.asunto ?? "");
  const [mensaje, setMensaje] = useState("Hola, ¿cómo estás?\n\nTe adjunto el presupuesto. Cualquier consulta, quedo a disposición.\n\nSaludos.");
  const [marcado, setMarcado] = useState(false);
  /** Abre el correo con todo escrito y, si era borrador, el presupuesto pasa a Enviado (con la fecha de hoy). */
  const enviar = async (donde: "correo" | "gmail") => {
    const q = (t: string) => encodeURIComponent(t);
    const url =
      donde === "gmail"
        ? `https://mail.google.com/mail/?view=cm&fs=1&to=${q(para)}&su=${q(asunto)}&body=${q(mensaje)}`
        : `mailto:${para.split(/[,;\s]+/).filter(Boolean).map(q).join(",")}?subject=${q(asunto)}&body=${q(mensaje)}`;
    if (donde === "gmail") window.open(url, "_blank", "noopener");
    else window.location.href = url;
    if (mail?.borrador && !marcado) {
      const r = await cambiarEstado(presupuestoId, "enviado");
      if (r?.ok !== false) {
        setMarcado(true);
        router.refresh();
      }
    }
  };
  const hoja = useRef<HTMLDivElement>(null);
  const espera = useRef<ReturnType<typeof setTimeout>>(undefined);
  // Con qué números se armó lo que está en pantalla: si no coincide con los de hoy, se avisa.
  const [firmaBase, setFirmaBase] = useState(guardado ? (firmaGuardada ?? "") : firma);
  const [estado, setEstado] = useState<Estado>(guardado ? "guardado" : null);
  const [editado, setEditado] = useState(!!guardado);

  useEffect(() => {
    if (hoja.current) hoja.current.innerHTML = limpiar(guardado ?? original);
    document.execCommand("defaultParagraphSeparator", false, "p");
    return () => clearTimeout(espera.current);
    // Solo al abrir: después manda lo que se escribe.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const guardarYa = async () => {
    if (!editable || !hoja.current) return;
    setEstado("guardando");
    const r = await guardarDocumentoCliente(presupuestoId, limpiar(hoja.current.innerHTML), firmaBase);
    setEstado(r?.ok ? "guardado" : "error");
  };
  const cambio = () => {
    if (!editable) return;
    setEditado(true);
    setEstado("guardando");
    clearTimeout(espera.current);
    espera.current = setTimeout(guardarYa, 1000);
  };

  /** Aplica un formato a lo seleccionado (como los botones de Word). */
  const cmd = (nombre: string, valor?: string) => {
    hoja.current?.focus();
    document.execCommand("styleWithCSS", false, "true");
    document.execCommand(nombre, false, valor);
    cambio();
  };
  const tamano = (pt: number) => {
    hoja.current?.focus();
    // execCommand solo sabe tamaños del 1 al 7: se marca con 7 y se cambia por el tamaño en puntos.
    document.execCommand("styleWithCSS", false, "false");
    document.execCommand("fontSize", false, "7");
    hoja.current?.querySelectorAll('font[size="7"]').forEach((f) => {
      const span = document.createElement("span");
      span.style.fontSize = `${pt}pt`;
      span.innerHTML = f.innerHTML;
      f.replaceWith(span);
    });
    cambio();
  };

  const terminar = async () => {
    clearTimeout(espera.current);
    if (editado) {
      await guardarYa();
      await terminarDocumentoCliente(presupuestoId);
    }
  };
  const pdf = async () => {
    await terminar();
    const titulo = document.title;
    document.title = nombreArchivo;
    window.print();
    document.title = titulo;
  };
  const word = async () => {
    await terminar();
    const cuerpo = limpiar(hoja.current?.innerHTML ?? "");
    const html =
      `<html xmlns:o="urn:schemas-microsoft-com:office:office" xmlns:w="urn:schemas-microsoft-com:office:word"><head><meta charset="utf-8"><title>${nombreArchivo}</title>` +
      `<style>body{font-family:Arial,sans-serif;font-size:11pt;line-height:1.4}</style></head><body>` +
      `<p><img src="${location.origin}/logo-quo.png" width="220" alt="quo·marketing"></p>${cuerpo}</body></html>`;
    const a = document.createElement("a");
    a.href = URL.createObjectURL(new Blob(["﻿", html], { type: "application/msword" }));
    a.download = `${nombreArchivo}.doc`;
    a.click();
    URL.revokeObjectURL(a.href);
  };
  const volverAlOriginal = async () => {
    if (!window.confirm("¿Volver al documento original?\n\nSe pierden los cambios que le hiciste y se arma de nuevo con los datos del presupuesto.")) return;
    clearTimeout(espera.current);
    if (hoja.current) hoja.current.innerHTML = limpiar(original);
    setFirmaBase(firma);
    setEditado(false);
    setEstado(null);
    await borrarDocumentoCliente(presupuestoId);
  };

  const viejo = editable && editado && firmaBase !== firma;

  return (
    <div className="space-y-3">
      <style>{"@media print { @page { margin: 15mm; } }"}</style>
      <div className="card flex flex-wrap items-center gap-2 px-3 py-2 print:hidden">
        <span className="text-xs text-zinc-500">{editable ? "✏️ Tocá el texto para editarlo" : "Versión anterior: solo para ver"}</span>
        <span className="flex-1" />
        {estado && (
          <span className={`text-xs ${estado === "error" ? "text-red-700" : estado === "guardando" ? "text-zinc-500" : "text-green-700"}`} role="status">
            {estado === "guardado" ? "✓ Guardado" : estado === "guardando" ? "Guardando…" : "No se pudo guardar"}
          </span>
        )}
        {editable && editado && <button type="button" className="btn-sec" onClick={volverAlOriginal}>Volver al original</button>}
        <button type="button" className="btn-sec" onClick={word}>⬇ Word</button>
        <button type="button" className="btn" onClick={pdf}>⬇ Descargar PDF</button>
        {mail && <button type="button" className="btn-sec" onClick={() => setVerMail((v) => !v)} aria-expanded={verMail}>✉️ Enviar por mail</button>}
      </div>

      {mail && verMail && (
        <div className="card space-y-2 px-4 py-3 text-sm print:hidden">
          <p className="font-medium">Enviar por mail</p>
          <ol className="list-decimal space-y-0.5 pl-5 text-xs text-zinc-600">
            <li>Tocá <b>⬇ Descargar PDF</b> (o Word) para tener el archivo.</li>
            <li>Completá a quién va y tocá <b>Abrir mi correo</b> (o <b>Abrir en Gmail</b>): se abre con el asunto y el texto escritos.</li>
            <li>Adjuntá el archivo y envialo.</li>
          </ol>
          <label className="block">Para <span className="text-xs text-zinc-500">(varios: separalos con coma)</span>
            <input className="input mt-1" type="text" value={para} onChange={(e) => setPara(e.target.value)} placeholder="nombre@empresa.com" />
          </label>
          <label className="block">Asunto
            <input className="input mt-1" value={asunto} onChange={(e) => setAsunto(e.target.value)} />
          </label>
          <label className="block">Mensaje
            <textarea className="input mt-1 min-h-24" value={mensaje} onChange={(e) => setMensaje(e.target.value)} />
          </label>
          <div className="flex flex-wrap items-center gap-2">
            <button type="button" className="btn" disabled={!para.trim()} onClick={() => enviar("correo")}>✉️ Abrir mi correo</button>
            <button type="button" className="btn-sec" disabled={!para.trim()} onClick={() => enviar("gmail")}>Abrir en Gmail</button>
            {mail.borrador && !marcado && <span className="text-xs text-zinc-500">Al abrir el correo, el presupuesto pasa a <b>Enviado</b>.</span>}
            {marcado && <span className="text-xs font-medium text-green-700">✓ El presupuesto pasó a Enviado</span>}
          </div>
        </div>
      )}

      {viejo && (
        <p className="rounded-md bg-amber-50 px-3 py-2 text-sm text-amber-900 print:hidden" role="alert">
          ⚠️ El presupuesto cambió (números, fechas o lugar) desde que editaste este documento. Revisalo, o tocá <b>Volver al original</b> para armarlo de nuevo.
        </p>
      )}

      {editable && (
        <div className="card sticky top-2 z-10 flex flex-wrap items-center gap-1.5 px-2 py-1.5 shadow-sm print:hidden" role="toolbar" aria-label="Formato">
          <select className="input w-36 py-1" aria-label="Tipografía" defaultValue="" onChange={(e) => { if (e.target.value) cmd("fontName", e.target.value); e.target.value = ""; }}>
            <option value="" disabled>Tipografía</option>
            {FUENTES.map((f) => <option key={f} value={f} style={{ fontFamily: f }}>{f}</option>)}
          </select>
          <select className="input w-24 py-1" aria-label="Tamaño" defaultValue="" onChange={(e) => { if (e.target.value) tamano(Number(e.target.value)); e.target.value = ""; }}>
            <option value="" disabled>Tamaño</option>
            {TAMANOS.map((t) => <option key={t} value={t}>{t}</option>)}
          </select>
          <Sep />
          <Boton titulo="Negrita (Ctrl+B)" onClick={() => cmd("bold")}><b>N</b></Boton>
          <Boton titulo="Cursiva (Ctrl+I)" onClick={() => cmd("italic")}><i className="font-serif">K</i></Boton>
          <Boton titulo="Subrayado (Ctrl+U)" onClick={() => cmd("underline")}><u>S</u></Boton>
          <label className="relative inline-flex h-8 min-w-8 cursor-pointer items-center justify-center rounded-md border border-zinc-200 bg-white text-sm font-bold text-red-600 hover:bg-zinc-50" title="Color de letra">
            A
            <input type="color" defaultValue="#dc2626" className="absolute inset-0 cursor-pointer opacity-0" onChange={(e) => cmd("foreColor", e.target.value)} aria-label="Color de letra" />
          </label>
          <Boton titulo="Resaltar" onClick={() => cmd("hiliteColor", "#fef08a")}><span className="bg-yellow-200 px-1">ab</span></Boton>
          <Boton titulo="Quitar formato" onClick={() => cmd("removeFormat")}><span className="text-xs">✕</span></Boton>
          <Sep />
          <Boton titulo="Alinear a la izquierda" onClick={() => cmd("justifyLeft")}><Lineas a="izq" /></Boton>
          <Boton titulo="Centrar" onClick={() => cmd("justifyCenter")}><Lineas a="centro" /></Boton>
          <Boton titulo="Alinear a la derecha" onClick={() => cmd("justifyRight")}><Lineas a="der" /></Boton>
          <Boton titulo="Justificar" onClick={() => cmd("justifyFull")}><Lineas a="just" /></Boton>
          <Sep />
          <Boton titulo="Viñetas" onClick={() => cmd("insertUnorderedList")}><span className="text-xs">• ―</span></Boton>
          <Boton titulo="Numeración" onClick={() => cmd("insertOrderedList")}><span className="text-xs">1.</span></Boton>
          <Sep />
          <Boton titulo="Deshacer (Ctrl+Z)" onClick={() => cmd("undo")}>↶</Boton>
          <Boton titulo="Rehacer (Ctrl+Y)" onClick={() => cmd("redo")}>↷</Boton>
        </div>
      )}

      <article className="mx-auto w-full max-w-[794px] bg-white px-6 py-10 shadow-md sm:px-16 print:max-w-none print:p-0 print:shadow-none">
        {/* eslint-disable-next-line @next/next/no-img-element */}
        <img src="/logo-quo.png" alt="quo·marketing" width={230} className="mb-2 h-auto w-[230px]" />
        <div
          ref={hoja}
          contentEditable={editable}
          suppressContentEditableWarning
          onInput={cambio}
          onBlur={() => estado === "guardando" && (clearTimeout(espera.current), guardarYa())}
          className="documento-cliente outline-none"
          style={{ fontFamily: "Arial, sans-serif", fontSize: "11.5pt", lineHeight: 1.45, color: "#111" }}
        />
      </article>
    </div>
  );
}

function Boton({ titulo, onClick, children }: { titulo: string; onClick: () => void; children: ReactNode }) {
  return (
    <button
      type="button"
      title={titulo}
      aria-label={titulo}
      // mousedown sin foco: así no se pierde lo que está seleccionado en el documento.
      onMouseDown={(e) => e.preventDefault()}
      onClick={onClick}
      className="inline-flex h-8 min-w-8 items-center justify-center rounded-md border border-zinc-200 bg-white px-1.5 text-sm hover:bg-zinc-50"
    >
      {children}
    </button>
  );
}

const Sep = () => <span className="mx-0.5 h-5 w-px bg-zinc-200" aria-hidden />;

/** Iconito de alineación: cuatro rayitas. */
function Lineas({ a }: { a: "izq" | "centro" | "der" | "just" }) {
  const anchos = a === "just" ? [14, 14, 14, 14] : [14, 9, 14, 9];
  const x = (w: number) => (a === "izq" || a === "just" ? 1 : a === "der" ? 15 - w : (16 - w) / 2);
  return (
    <svg width="16" height="14" viewBox="0 0 16 14" aria-hidden>
      {anchos.map((w, i) => <rect key={i} x={x(w)} y={1 + i * 3.4} width={w} height="1.6" fill="currentColor" />)}
    </svg>
  );
}
