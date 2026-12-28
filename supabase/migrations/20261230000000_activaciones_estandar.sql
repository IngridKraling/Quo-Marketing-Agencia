-- Rubros de «precio de venta fijo»: el precio del concepto es de venta y la línea no tiene costo presupuestado
-- (el costo real son las horas de Personal y las compras imputadas al presupuesto). Para Activaciones estándar.

-- Nuevo modo de rubro.
alter table public.rubros drop constraint if exists rubros_modo_check;
alter table public.rubros add constraint rubros_modo_check check (modo in ('estandar', 'medida', 'periodo', 'salidas', 'unidad', 'venta'));

-- Cada línea sabe si es de venta fija (lo pone la base según el rubro, al guardar).
alter table public.presupuesto_lineas add column if not exists venta_fija boolean not null default false;
create or replace function public.linea_venta_fija() returns trigger
  language plpgsql as $$
begin
  new.venta_fija := coalesce((select r.modo = 'venta' from public.rubros r where r.id = new.rubro_id), false);
  return new;
end $$;
drop trigger if exists linea_venta_fija on public.presupuesto_lineas;
create trigger linea_venta_fija before insert or update of rubro_id on public.presupuesto_lineas
  for each row execute function public.linea_venta_fija();

-- Rubro Activaciones estándar (BTL) y sus conceptos con el precio de venta del 4to trimestre.
insert into public.rubros (nombre, orden, area_id, modo)
select 'Activaciones estándar', 5, a.id, 'venta' from public.areas a
where a.prefijo = 'BTL'
  and not exists (select 1 from public.rubros r where r.nombre = 'Activaciones estándar' and r.area_id = a.id);
update public.rubros set modo = 'venta'
where nombre = 'Activaciones estándar' and area_id = (select id from public.areas where prefijo = 'BTL');

insert into public.conceptos (rubro_id, nombre, unidad, origen, tarifa)
select r.id, v.nombre, 'Unidad', 'propio', v.precio
from public.rubros r
cross join (values
  ('Fee mensual', 3148721),
  ('Estática de marca', 272605),
  ('Activación chica', 381511),
  ('Activación grande', 542374),
  ('Traslado de materiales', 80358)
) as v(nombre, precio)
where r.nombre = 'Activaciones estándar' and r.area_id = (select id from public.areas where prefijo = 'BTL')
  and not exists (select 1 from public.conceptos c where c.rubro_id = r.id and c.nombre = v.nombre);

-- Las líneas que ya existieran en ese rubro.
update public.presupuesto_lineas l set venta_fija = true
from public.rubros r where r.id = l.rubro_id and r.modo = 'venta' and not l.venta_fija;

notify pgrst, 'reload schema';
