-- Área "Agencia": lo que no entra en ninguna otra área (ID AG-CLIENTE-001). Va al final del panel.
insert into public.areas (nombre, prefijo, orden, color, con_evento)
values ('Agencia', 'AG', 90, '#71717a', false)
on conflict do nothing;

notify pgrst, 'reload schema';
