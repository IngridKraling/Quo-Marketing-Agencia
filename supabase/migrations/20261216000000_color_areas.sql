-- Color de cada área (etiquetas y gráficos). Se elige en Configuración → Áreas.
alter table public.areas add column if not exists color text;

-- Las que no tienen color arrancan con el que ya usaba el Panel (paleta según el orden A → Z).
with paleta as (
  select * from (values (1, '#257de0'), (2, '#f47230'), (3, '#00b894'), (4, '#f2a600'), (5, '#ee7fac'), (6, '#008a17'), (7, '#6a4ce2')) as p(n, color)
), numeradas as (
  select id, row_number() over (order by upper(trim(nombre)) = 'OTROS', lower(trim(nombre))) as n from public.areas
)
update public.areas a
set color = coalesce(p.color, '#a1a1aa')
from numeradas x
left join paleta p on p.n = x.n
where a.id = x.id and a.color is null;
