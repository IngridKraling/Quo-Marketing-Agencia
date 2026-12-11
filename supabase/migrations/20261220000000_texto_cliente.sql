-- "Cómo lo ve el cliente": texto opcional de cada concepto para el documento que se le manda al cliente.
alter table public.conceptos add column if not exists texto_cliente text;
notify pgrst, 'reload schema';
