-- Agregados: el cliente pide algo más sobre un presupuesto ya enviado o aprobado. Se puede correr más de una vez.
--   · El agregado es un presupuesto aparte (se manda y se aprueba solo), unido a su original con agregado_de.
--     Su ID es el del original + "-A1", "-A2", etc.
--   · Al aprobarse, su fila de Facturación se suma a la del original si todavía no tiene FC N° (sumada_a):
--     en Facturación se ve una sola fila con el total y se le carga una sola OC y una sola FC.
--     Si el original ya estaba facturado, el agregado queda en una fila aparte.
alter table public.presupuestos
  add column if not exists agregado_de uuid references public.presupuestos(id) on delete set null;
create index if not exists presupuestos_agregado_de_idx on public.presupuestos (agregado_de);

alter table public.presupuesto_facturas
  add column if not exists sumada_a uuid references public.presupuesto_facturas(id) on delete set null;
create index if not exists presupuesto_facturas_sumada_a_idx on public.presupuesto_facturas (sumada_a);

notify pgrst, 'reload schema';
