"use client";

import Link from "next/link";
import { useSearchParams } from "next/navigation";

/** Si se llegó desde una tarjeta del Panel (?volver=/panel?…), link para volver al panel tal como estaba. */
export function VolverAlPanel() {
  const volver = useSearchParams().get("volver");
  if (!volver || !(volver === "/panel" || volver.startsWith("/panel?"))) return null;
  return (
    <Link href={volver} className="btn-sec gap-1">
      <span aria-hidden>←</span> Volver al panel
    </Link>
  );
}
