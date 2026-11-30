-- Áreas cuyos presupuestos no son eventos (Trade): no muestran "Fecha del evento". Se puede correr más de una vez.
alter table public.areas add column if not exists con_evento boolean not null default true;
update public.areas set con_evento = false where prefijo = 'TM';

notify pgrst, 'reload schema';
