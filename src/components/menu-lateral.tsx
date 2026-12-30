"use client";

import Image from "next/image";
import Link from "next/link";
import { usePathname } from "next/navigation";
import { Fragment, useEffect, useRef, useState, type ReactNode } from "react";

const ICONOS: Record<string, ReactNode> = {
  pendientes: <path d="M9 11l3 3 8-8M20 12v7a2 2 0 0 1-2 2H6a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2h9" />,
  panel: <path d="M4 20V10M10 20V4M16 20v-7M22 20H2" />,
  presupuestos: <path d="M7 3h7l5 5v13H7zM14 3v5h5M10 13h6M10 17h6" />,
  facturacion: <path d="M6 3h12v18l-3-2-3 2-3-2-3 2zM9 8h6M9 12h6M9 16h3" />,
  compras: <path d="M3 4h2l2.4 11h11l2-8H6.2M9 20a1 1 0 1 0 0-2 1 1 0 0 0 0 2M18 20a1 1 0 1 0 0-2 1 1 0 0 0 0 2" />,
  conceptos: <path d="M4 6h16M4 12h16M4 18h10" />,
  clientes: <path d="M16 19v-1a4 4 0 0 0-8 0v1M12 11a3 3 0 1 0 0-6 3 3 0 0 0 0 6M19 19v-1a3 3 0 0 0-2-2.8M17 5.2a3 3 0 0 1 0 5.6" />,
  configuracion: <path d="M12 15a3 3 0 1 0 0-6 3 3 0 0 0 0 6M19 12a7 7 0 0 0-.1-1.2l2-1.5-2-3.4-2.4 1a7 7 0 0 0-2-1.2L14 3h-4l-.5 2.7a7 7 0 0 0-2 1.2l-2.4-1-2 3.4 2 1.5a7 7 0 0 0 0 2.4l-2 1.5 2 3.4 2.4-1a7 7 0 0 0 2 1.2L10 21h4l.5-2.7a7 7 0 0 0 2-1.2l2.4 1 2-3.4-2-1.5c.1-.4.1-.8.1-1.2" />,
  personal: <path d="M9 11a4 4 0 1 0 0-8 4 4 0 0 0 0 8M2 21v-1a6 6 0 0 1 12 0v1M16 3.1a4 4 0 0 1 0 7.8M22 21v-1a6 6 0 0 0-4-5.6" />,
  proveedores: <path d="M3 7h11v9H3zM14 10h4l3 3v3h-7M7 19a2 2 0 1 0 0-4 2 2 0 0 0 0 4M17 19a2 2 0 1 0 0-4 2 2 0 0 0 0 4" />,
  cuentas: <path d="M3 6h18v12H3zM3 10h18M7 15h4" />,
  salir: <path d="M15 17l5-5-5-5M20 12H9M12 21H5V3h7" />,
};

const Icono = ({ nombre }: { nombre: string }) => (
  <svg viewBox="0 0 24 24" className="size-5 shrink-0" fill="none" stroke="currentColor" strokeWidth={1.7} strokeLinecap="round" strokeLinejoin="round" aria-hidden>
    {ICONOS[nombre]}
  </svg>
);

/** Agrupado por tema, para que se entienda de un vistazo dónde está cada cosa. */
const LINKS = [
  { href: "/pendientes", label: "Pendientes", icono: "pendientes" },
  { href: "/presupuestos", label: "Presupuestos", icono: "presupuestos", grupo: "Ventas" },
  { href: "/facturacion", label: "Facturación", icono: "facturacion" },
  { href: "/cuentas", label: "Cuentas corrientes", icono: "cuentas" },
  { href: "/compras", label: "Compras", icono: "compras", grupo: "Gastos" },
  { href: "/personal", label: "Personal", icono: "personal" },
  { href: "/panel", label: "Panel", icono: "panel", grupo: "Análisis" },
  { href: "/catalogo", label: "Catálogo", icono: "conceptos", grupo: "Ajustes" },
  { href: "/configuracion", label: "Configuración", icono: "configuracion" },
];

const CLAVE = "quo-menu-fijo";

/**
 * Menú lateral con el logo. En pantallas grandes se puede plegar (queda solo con íconos, para dar lugar a las
 * tablas anchas) y recuerda la elección. En el celular es un menú que se abre con el botón de arriba.
 */
export function MenuLateral({ salir, pendientes = 0 }: { salir: () => Promise<void>; pendientes?: number }) {
  return <MenuLateralVista salir={salir} pathname={usePathname()} pendientes={pendientes} />;
}

/** Mientras se resuelve la ruta (prerender), el mismo menú sin la sección actual resaltada. */
export function MenuLateralSinRuta({ salir, pendientes = 0 }: { salir: () => Promise<void>; pendientes?: number }) {
  return <MenuLateralVista salir={salir} pathname="" pendientes={pendientes} />;
}

function MenuLateralVista({ salir, pathname, pendientes }: { salir: () => Promise<void>; pathname: string; pendientes: number }) {
  // Pantallas grandes: el menú queda plegado (solo íconos) y se abre al acercar el cursor; se cierra al sacarlo.
  // "Dejar abierto" lo fija desplegado (se recuerda en este navegador).
  const [fijo, setFijo] = useState(false);
  const [encima, setEncima] = useState(false);
  const espera = useRef<ReturnType<typeof setTimeout> | null>(null);
  const [abierto, setAbierto] = useState(false); // celular
  const desplegado = fijo || encima;
  const plegado = !desplegado;

  useEffect(() => {
    try {
      // Sin preferencia guardada: en pantallas anchas el menú queda abierto (con los nombres); en las chicas, plegado.
      const guardado = localStorage.getItem(CLAVE);
      // eslint-disable-next-line react-hooks/set-state-in-effect -- preferencia guardada en este navegador
      setFijo(guardado ? guardado === "1" : window.innerWidth >= 1536);
    } catch {}
  }, []);
  // Un instante de espera para que no se abra ni se cierre por pasar el mouse de largo.
  const programar = (valor: boolean, ms: number) => {
    if (espera.current) clearTimeout(espera.current);
    espera.current = setTimeout(() => setEncima(valor), ms);
  };
  // Al navegar en el celular, se cierra el menú.
  // eslint-disable-next-line react-hooks/set-state-in-effect
  useEffect(() => setAbierto(false), [pathname]);

  function fijar() {
    setFijo((f) => {
      try {
        localStorage.setItem(CLAVE, f ? "0" : "1");
      } catch {}
      return !f;
    });
    setEncima(false);
  }

  const enlaces = (compacto: boolean) => (
    <nav className="flex flex-1 flex-col gap-0.5">
      {LINKS.map((l) => {
        const activo = !!pathname && (pathname === l.href || pathname.startsWith(`${l.href}/`));
        return (
          <Fragment key={l.href}>
          {l.grupo && (compacto ? <span className="mx-3 my-2 border-t border-zinc-100" /> : <span className="mb-1 mt-3 px-3 text-[10.5px] font-semibold uppercase tracking-wider text-zinc-400">{l.grupo}</span>)}
          <Link
            href={l.href}
            title={compacto ? l.label : undefined}
            aria-current={activo ? "page" : undefined}
            className={`flex items-center gap-3 rounded-lg px-3 py-2 text-sm font-medium ${
              activo ? "bg-quo-50 text-quo-600" : "text-zinc-600 hover:bg-zinc-100 hover:text-zinc-900"
            } ${compacto ? "justify-center px-2" : ""}`}
          >
            <span className="relative">
              <Icono nombre={l.icono} />
              {/* Numerito de Pendientes (en el menú plegado, sobre el ícono). */}
              {l.href === "/pendientes" && pendientes > 0 && compacto && (
                <span className="absolute -right-2 -top-1.5 min-w-4 rounded-full bg-red-600 px-1 text-center text-[10px] font-bold leading-4 text-white">{pendientes}</span>
              )}
            </span>
            {!compacto && l.label}
            {!compacto && l.href === "/pendientes" && pendientes > 0 && (
              <span className="ml-auto rounded-full bg-red-600 px-1.5 text-[11px] font-bold leading-5 text-white">{pendientes}</span>
            )}
          </Link>
          </Fragment>
        );
      })}
      <form action={salir} className="mt-auto">
        <button
          title={compacto ? "Salir" : undefined}
          className={`flex w-full items-center gap-3 rounded-md px-3 py-2 text-sm text-zinc-500 hover:bg-zinc-100 hover:text-zinc-900 ${compacto ? "justify-center px-2" : ""}`}
        >
          <Icono nombre="salir" />
          {!compacto && "Salir"}
        </button>
      </form>
    </nav>
  );

  return (
    <>
      {/* Celular: barra de arriba con logo y botón de menú */}
      <header className="sticky top-0 z-30 flex items-center justify-between border-b border-zinc-200 bg-white px-4 py-2 md:hidden print:hidden">
        <Link href="/presupuestos" aria-label="Quo Marketing · Presupuestos">
          <Image src="/logo-quo.png" alt="quo·marketing" width={140} height={22} priority />
        </Link>
        <button type="button" className="btn-sec" onClick={() => setAbierto(true)} aria-expanded={abierto} aria-controls="menu-celular">
          Menú
        </button>
      </header>
      {abierto && (
        <div className="fixed inset-0 z-40 md:hidden print:hidden" id="menu-celular">
          <button type="button" className="absolute inset-0 bg-black/30" aria-label="Cerrar menú" onClick={() => setAbierto(false)} />
          <aside className="relative flex h-full w-64 flex-col gap-6 bg-white p-4 shadow-xl">
            <Image src="/logo-quo.png" alt="quo·marketing" width={170} height={27} />
            {enlaces(false)}
          </aside>
        </div>
      )}

      {/* Pantallas grandes: plegado ocupa solo los íconos; al acercar el cursor se despliega por encima del contenido. */}
      <div className={`hidden shrink-0 transition-[width] md:block print:hidden ${fijo ? "w-56" : "w-16"}`}>
        <aside
          onMouseEnter={() => programar(true, 120)}
          onMouseLeave={() => programar(false, 200)}
          className={`fixed left-0 top-0 z-40 flex h-screen flex-col gap-6 border-r border-zinc-200 bg-white py-4 transition-[width] ${
            plegado ? "w-16 px-2" : "w-56 px-3"
          } ${encima && !fijo ? "shadow-xl" : ""}`}
        >
          <Link href="/presupuestos" className={`block ${plegado ? "mx-auto" : "px-2"}`} aria-label="Quo Marketing · Presupuestos">
            {plegado ? (
              <Image src="/logo-quo-corto.png" alt="quo" width={36} height={36} />
            ) : (
              <Image src="/logo-quo.png" alt="quo·marketing" width={180} height={28} priority />
            )}
          </Link>
          {enlaces(plegado)}
          {desplegado && (
            <button
              type="button"
              onClick={fijar}
              className="flex items-center justify-center rounded-md py-1 text-xs text-zinc-400 hover:bg-zinc-100 hover:text-zinc-700"
              title={fijo ? "Volver a que se abra solo al acercar el cursor" : "Dejar el menú siempre abierto"}
            >
              {fijo ? "« Plegar" : "Dejar abierto"}
            </button>
          )}
        </aside>
      </div>
    </>
  );
}
