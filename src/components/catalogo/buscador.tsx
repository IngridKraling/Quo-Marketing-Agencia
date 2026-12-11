"use client";

import { usePathname, useRouter, useSearchParams } from "next/navigation";
import { useEffect, useRef, useState } from "react";

/** Buscador que filtra mientras escribís (cambia ?q= en la dirección). */
export function Buscador({ placeholder }: { placeholder: string }) {
  const router = useRouter();
  const pathname = usePathname();
  const params = useSearchParams();
  const [texto, setTexto] = useState(params.get("q") ?? "");
  const espera = useRef<ReturnType<typeof setTimeout>>(undefined);
  useEffect(() => () => clearTimeout(espera.current), []);
  return (
    <input
      type="search"
      value={texto}
      placeholder={placeholder}
      aria-label={placeholder}
      className="input sm:w-72"
      onChange={(e) => {
        const v = e.target.value;
        setTexto(v);
        clearTimeout(espera.current);
        espera.current = setTimeout(() => {
          const p = new URLSearchParams(params.toString());
          if (v.trim()) p.set("q", v.trim());
          else p.delete("q");
          const s = p.toString();
          router.replace(s ? `${pathname}?${s}` : pathname, { scroll: false });
        }, 250);
      }}
    />
  );
}
