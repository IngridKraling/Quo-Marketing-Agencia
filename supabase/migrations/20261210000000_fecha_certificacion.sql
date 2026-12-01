-- Trade: fecha de certificación (último paso de la ejecución en el PDV). Se carga en el presupuesto aprobado y no
-- cambia el estado. En el Panel, "Ejecución" cuenta Trade por esta fecha. Se puede correr más de una vez.
alter table public.presupuestos add column if not exists fecha_certificacion date;

notify pgrst, 'reload schema';
