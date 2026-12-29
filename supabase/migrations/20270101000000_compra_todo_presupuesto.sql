-- Compras: una fila de factura puede ir al presupuesto entero (la factura no detalla línea por línea).
-- Se reparte entre las líneas que no tienen factura propia, en proporción a lo presupuestado.
alter table public.facturas_compra_items add column if not exists todo_presupuesto boolean not null default false;
notify pgrst, 'reload schema';
