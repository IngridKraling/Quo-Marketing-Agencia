import { Suspense } from "react";
import { cerrarSesion } from "@/app/actions";
import { MenuLateral, MenuLateralSinRuta } from "@/components/menu-lateral";
import { contarPendientes } from "@/lib/servicios/pendientes";

export default function AppLayout({ children }: LayoutProps<"/">) {
  return (
    <div className="min-h-screen md:flex">
      <Suspense fallback={<MenuLateralSinRuta salir={cerrarSesion} />}>
        <MenuConPendientes />
      </Suspense>
      <main className="mx-auto w-full min-w-0 max-w-[1600px] px-4 py-6">{children}</main>
    </div>
  );
}

/** El menú con el numerito de Pendientes. */
async function MenuConPendientes() {
  const pendientes = await contarPendientes();
  return <MenuLateral salir={cerrarSesion} pendientes={pendientes} />;
}
