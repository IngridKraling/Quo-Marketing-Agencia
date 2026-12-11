-- Documento para el cliente: lugar y rango de fechas del evento, y el documento editado (se guarda solo).
-- Se puede correr más de una vez.
alter table public.presupuestos add column if not exists lugar text;
alter table public.presupuestos add column if not exists fecha_evento_hasta date;

create table if not exists public.documentos_cliente (
  presupuesto_id uuid primary key references public.presupuestos(id) on delete cascade,
  html text not null,
  -- Huella de los números con los que se armó: si cambian, se avisa que el documento quedó viejo.
  firma text,
  -- Pasa a true al descargarlo (PDF o Word). Mientras no, figura en Pendientes.
  terminado boolean not null default false,
  updated_at timestamptz not null default now()
);

alter table public.documentos_cliente enable row level security;
do $$
begin
  if not exists (select 1 from pg_policies where schemaname = 'public' and tablename = 'documentos_cliente' and policyname = 'autenticados') then
    create policy "autenticados" on public.documentos_cliente for all to authenticated using (true) with check (true);
  end if;
end $$;

notify pgrst, 'reload schema';
