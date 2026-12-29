-- Clientes de la agencia y razones sociales de Sigma.
-- Un cliente de la agencia (los que tienen código: CCU, ARCA, ROMAR…) puede agrupar varias razones sociales de Sigma
-- (ej. ROMAR → Gemsa Automotores, Rolcar, BYD…). La razón social apunta a su cliente con grupo_id.
-- Se puede correr más de una vez.

alter table public.clientes add column if not exists grupo_id uuid references public.clientes(id) on delete set null;
create index if not exists clientes_grupo_id_idx on public.clientes (grupo_id);

-- ---------- Razones sociales de Sigma → cliente de la agencia ----------
update public.clientes r
set grupo_id = g.id
from (values
  ('007006', 'CCU'),    -- CIA INDUSTRIAL CERVECERA S A
  ('000003', 'ADO'),    -- AGUAS DE ORIGEN S.A
  ('007007', 'ARCA'),   -- SALTA REFRESCOS S A
  ('080146', 'ARCA'),   -- MONSTER ENERGY ARGENTINA S.A.
  ('001086', 'ROMAR'),  -- GEMSA AUTOMOTORES S A
  ('008002', 'ROMAR'),  -- ROLCAR S.A.
  ('001033', 'ROMAR'),  -- BROOK MOTORS S. A.
  ('000056', 'ROMAR'),  -- BYD AUTO ARGENTINA S.A.U.
  ('000001', 'ROMAR'),  -- MATSU S. A. S.
  ('001222', 'ROMAR'),  -- TEILEN S.A.
  ('000053', 'ROMAR')   -- LOONG CARS S. A. S.
) as m(sigma, codigo)
join public.clientes g on g.codigo = m.codigo
where trim(r.sigma_cliente_id) = m.sigma and r.codigo is null and r.id <> g.id;

-- Loong Cars es marca de ROMAR (al facturar, la marca elige la razón social).
insert into public.marcas (cliente_id, nombre)
select id, 'LOONG' from public.clientes where codigo = 'ROMAR'
on conflict (cliente_id, nombre) do nothing;

-- ---------- Clientes de la agencia que en Sigma son una sola razón social: llevan código propio ----------
update public.clientes c
set codigo = m.codigo
from (values
  ('080149', 'ARCOR'),       -- ARCOR S A I C
  ('000002', 'BADIE'),       -- BADIE S.A.
  ('001045', 'CENSYS'),      -- CENSYS S.A.
  ('001063', 'DISCOMEF'),    -- DISCOMEF S. R. L.
  ('000030', 'PORTAL'),      -- DISTRIBUIDORA PORTAL S.R.L.
  ('080133', 'DISTRINANDO'), -- DISTRINANDO S A
  ('000052', 'MARIPOSA'),    -- ESTABLECIMIENTO LA MARIPOSA S A
  ('080122', 'EUROSTIL'),    -- EUROSTIL ARGENTINA SA
  ('000054', 'MUNOZ'),       -- HIJOS DE SALVADOR MUÑOZ S. A.
  ('080138', 'MARTU'),       -- MARTU BEBIDAS S. A. S.
  ('080140', 'CANUELAS'),    -- MOLINO CAÑUELAS S.A.C.I.F.I.A.
  ('080123', 'NOVALOOK'),    -- NOVALOOK ARGENTINA S.R.L.
  ('080121', 'PLUMARI'),     -- PLUMARI S A
  ('080132', 'ALPALO'),      -- PRODUCCIONES ALPALO S.A.S.
  ('080137', 'PRODUNOA'),    -- PRODUNOA SA
  ('000132', 'REGINALD')     -- REGINALD LEE S A
) as m(sigma, codigo)
where trim(c.sigma_cliente_id) = m.sigma
  and c.codigo is null
  and c.grupo_id is null
  and not exists (select 1 from public.clientes x where x.codigo = m.codigo);

-- ---------- Presupuestos hechos a una razón social: pasan a su cliente de la agencia ----------
-- La marca pasa a ser la de esa razón social (ej. BYD) si no tenían o decía OTROS. El ID del presupuesto no cambia.
update public.presupuestos p
set cliente_id = r.grupo_id,
    marca = case
      when coalesce(nullif(trim(p.marca), ''), 'OTROS') = 'OTROS' then coalesce(
        (select m.nombre from public.marcas m
          where m.cliente_id = r.grupo_id and upper(r.nombre) like '%' || upper(m.nombre) || '%'
          order by length(m.nombre) desc limit 1),
        trim(r.nombre))
      else p.marca
    end
from public.clientes r
where p.cliente_id = r.id and r.grupo_id is not null;
