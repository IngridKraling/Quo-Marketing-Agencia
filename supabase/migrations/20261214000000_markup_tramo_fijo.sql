-- Trade: el markup por tramo de un presupuesto queda fijo desde la versión 1. Al crear una versión nueva se guarda
-- el de la versión que se mandó, y las siguientes lo usan aunque el costo total cambie de rango.
-- Se puede correr más de una vez.
alter table public.presupuestos add column if not exists markup_tramo_fijo numeric(6,3);

-- Los que ya tienen versión 2 o más: se toma el de su versión 1.
update public.presupuestos p
  set markup_tramo_fijo = (v.datos -> 'parametros' ->> 'markupTramo')::numeric
  from public.presupuesto_versiones v
  where v.presupuesto_id = p.id and v.version = 1 and p.version > 1
    and p.markup_tramo_fijo is null
    and coalesce(v.datos -> 'parametros' ->> 'markupTramo', '') <> '';

notify pgrst, 'reload schema';
