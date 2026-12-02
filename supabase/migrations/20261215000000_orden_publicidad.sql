-- Orden de publicidad (Proyectos especiales → Plan de medios): radios por plaza con los pases de cada día.
-- Se guarda como una línea del presupuesto; el costo y la venta de la línea salen de la orden.
alter table public.presupuesto_lineas add column if not exists orden_publicidad jsonb;
