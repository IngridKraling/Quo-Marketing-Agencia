-- Emisoras (Plan de medios) y soportes (Vía pública) de cada proveedor, sin precios: el precio se carga en cada
-- orden de publicidad o presupuesto. Se puede correr más de una vez.
create table if not exists public.proveedor_medios (
  id uuid primary key default gen_random_uuid(),
  proveedor_id uuid not null references public.proveedores(id) on delete cascade,
  clase text not null check (clase in ('emisora', 'soporte')),
  -- Emisora: su nombre. Soporte: la ubicación.
  nombre text not null,
  -- Emisora: radio / tv. Soporte: Cartel, Luneta de colectivo, Pantalla LED, Gigantografía, Otro.
  tipo text,
  provincia text,
  medida text,
  created_at timestamptz not null default now()
);
create index if not exists proveedor_medios_proveedor_idx on public.proveedor_medios (proveedor_id);

alter table public.proveedor_medios enable row level security;
do $$
begin
  if not exists (select 1 from pg_policies where schemaname = 'public' and tablename = 'proveedor_medios' and policyname = 'autenticados') then
    create policy "autenticados" on public.proveedor_medios for all to authenticated using (true) with check (true);
  end if;
end $$;

notify pgrst, 'reload schema';
