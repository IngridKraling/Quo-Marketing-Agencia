-- Fecha de envío del presupuesto (para ver cuántos días lleva sin respuesta) y nombre de cada usuario
-- (para mostrar quién elaboró cada presupuesto). Se puede correr más de una vez.

alter table public.presupuestos add column if not exists fecha_envio date;
-- Los que ya están enviados no tienen fecha: se usa la última modificación (se puede corregir en el presupuesto).
update public.presupuestos
  set fecha_envio = (updated_at at time zone 'America/Argentina/Buenos_Aires')::date
  where estado::text = 'enviado' and fecha_envio is null;

-- Usuarios de la app con el nombre que se muestra (se carga en Configuración → Usuarios).
create table if not exists public.usuarios (
  id uuid primary key references auth.users(id) on delete cascade,
  email text not null,
  nombre text
);
alter table public.usuarios enable row level security;
do $$
begin
  if not exists (select 1 from pg_policies where schemaname = 'public' and tablename = 'usuarios' and policyname = 'autenticados') then
    create policy "autenticados" on public.usuarios for all to authenticated using (true) with check (true);
  end if;
end $$;

-- Los usuarios que ya existen.
insert into public.usuarios (id, email)
  select id, coalesce(email, '') from auth.users
  on conflict (id) do nothing;

-- Los que se creen después se agregan solos.
create or replace function public.agregar_usuario() returns trigger
  language plpgsql security definer set search_path = public as $$
begin
  insert into public.usuarios (id, email) values (new.id, coalesce(new.email, '')) on conflict (id) do nothing;
  return new;
end $$;
drop trigger if exists agregar_usuario on auth.users;
create trigger agregar_usuario after insert on auth.users
  for each row execute function public.agregar_usuario();

notify pgrst, 'reload schema';
