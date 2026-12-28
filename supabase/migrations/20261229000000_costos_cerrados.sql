-- Cerrar costos de un presupuesto: ya no aparece para imputar en Compras ni en Personal (se puede reabrir).
alter table public.presupuestos add column if not exists costos_cerrados_at timestamptz;

notify pgrst, 'reload schema';
