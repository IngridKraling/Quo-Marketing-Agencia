-- Pendientes y cobranzas. Se puede correr más de una vez.
--   oc_pedidos: cada vez que se le pidió la OC al cliente (para ver cuántas veces y desde cuándo).
--   fecha_fc:    cuándo se cargó el FC N° (se completa sola; para contar los días de cobranza).
--   fecha_cobro: cuándo se cobró (se pide al marcar "Cobrada").
alter table public.presupuesto_facturas add column if not exists oc_pedidos date[] not null default '{}';
alter table public.presupuesto_facturas add column if not exists fecha_fc date;
alter table public.presupuesto_facturas add column if not exists fecha_cobro date;

-- Las que ya tienen FC: se toma el mes de la factura (o la última modificación) como fecha aproximada.
update public.presupuesto_facturas
  set fecha_fc = coalesce(periodo, (updated_at at time zone 'America/Argentina/Buenos_Aires')::date)
  where coalesce(trim(fc_numero), '') <> '' and fecha_fc is null;

notify pgrst, 'reload schema';
