-- Papelera de presupuestos: "Eliminar" no borra, marca la fecha y quién lo hizo. Los eliminados no aparecen en
-- Presupuestos, Facturación ni Panel; se restauran o se borran definitivamente desde la Papelera.
-- Se puede correr más de una vez.
alter table public.presupuestos add column if not exists eliminado_at timestamptz;
alter table public.presupuestos add column if not exists eliminado_por uuid references auth.users(id) on delete set null;

notify pgrst, 'reload schema';
