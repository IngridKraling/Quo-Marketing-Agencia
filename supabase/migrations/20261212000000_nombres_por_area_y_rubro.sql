-- Antes un nombre de rubro o de concepto no se podía repetir en toda la app (ej. no se podía crear el rubro
-- "Varios" con el concepto "Varios" si ya había un concepto "Varios" en otro rubro). Ahora:
--   rubros:    el nombre no se repite dentro de la misma área (los comunes, sin área, cuentan como una).
--   conceptos: el nombre no se repite dentro del mismo rubro.
-- Se puede correr más de una vez.
alter table public.rubros drop constraint if exists rubros_nombre_key;
alter table public.conceptos drop constraint if exists conceptos_nombre_key;
create unique index if not exists rubros_nombre_por_area
  on public.rubros (coalesce(area_id, '00000000-0000-0000-0000-000000000000'::uuid), nombre);
create unique index if not exists conceptos_nombre_por_rubro on public.conceptos (rubro_id, nombre);

notify pgrst, 'reload schema';
