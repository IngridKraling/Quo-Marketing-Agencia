-- Compras: facturas de compra imputadas ítem por ítem a presupuestos (o a Agencia), con la cuenta de Sigma
-- de cada ítem y el pago en cuotas. Se puede correr más de una vez.

-- Cuentas de Sigma para compras (del Excel CUENTAS_COMPRAS). Cada cuenta es de un área.
create table if not exists public.cuentas_sigma (
  id uuid primary key default gen_random_uuid(),
  cuenta text not null,
  subcuenta int not null,
  nombre text not null,
  area_id uuid references public.areas(id) on delete set null,
  orden int not null default 0,
  activo boolean not null default true,
  unique (cuenta, subcuenta)
);

insert into public.cuentas_sigma (cuenta, subcuenta, nombre, area_id, orden)
select v.cuenta, v.subcuenta, v.nombre, a.id, v.orden
from (values
  ('CMV TRADE', 1, 'CARTELERIA/ PLOTEO', 'TM', 0),
  ('CMV TRADE', 2, 'FLETES/ ENVIO', 'TM', 1),
  ('CMV TRADE', 3, 'COMBUSTIBLE', 'TM', 2),
  ('CMV TRADE', 4, 'VIATICOS Y MOVILIDAD', 'TM', 3),
  ('CMV TRADE', 5, 'VARIOS', 'TM', 4),
  ('CMV TRADE', 6, 'KM RECORRIDOS', 'TM', 5),
  ('CMV TRADE', 7, 'PINTURA', 'TM', 6),
  ('CMV TRADE', 8, 'SEGUROS', 'TM', 7),
  ('CMV BTL', 1, 'HS AYUDANTES - SALTA', 'BTL', 8),
  ('CMV BTL', 2, 'HS AYUDANTES - TUCUMAN', 'BTL', 9),
  ('CMV BTL', 3, 'HS EXTRAS AYUDANTES - SALTA', 'BTL', 10),
  ('CMV BTL', 4, 'HS EXTRAS AYUDANTES - TUCUMAN', 'BTL', 11),
  ('CMV BTL', 5, 'HS PROMOTORAS - SALTA', 'BTL', 12),
  ('CMV BTL', 6, 'HS PROMOTORAS - TUCUMAN', 'BTL', 13),
  ('CMV BTL', 7, 'TECNICA', 'BTL', 14),
  ('CMV BTL', 8, 'DJ', 'BTL', 15),
  ('CMV BTL', 9, 'COBERTURA', 'BTL', 16),
  ('CMV BTL', 10, 'HIELO', 'BTL', 17),
  ('CMV BTL', 11, 'FLETES/ ENVIOS', 'BTL', 18),
  ('CMV BTL', 12, 'COMBUSTIBLE', 'BTL', 19),
  ('CMV BTL', 14, 'CARTELERIA/ PLOTEOS', 'BTL', 20),
  ('CMV BTL', 15, 'UNIFORMES', 'BTL', 21),
  ('CMV BTL', 16, 'SPONSOREOS', 'BTL', 22),
  ('CMV BTL', 17, 'VIATICOS Y MOVILIDAD', 'BTL', 23),
  ('CMV BTL', 18, 'HOSPEDAJE', 'BTL', 24),
  ('CMV BTL', 19, 'GRAFICA', 'BTL', 25),
  ('CMV BTL', 20, 'VARIOS', 'BTL', 26),
  ('CMV BTL', 21, 'ELEMENTOS STAND', 'BTL', 27),
  ('CMV BTL', 22, 'INFLUENCER', 'BTL', 28),
  ('CMV BTL', 23, 'KM RECORRIDOS', 'BTL', 29),
  ('CMV BTL', 24, 'FEE DE ESPACIO', 'BTL', 30),
  ('CMV BTL', 25, 'SEGUROS', 'BTL', 31),
  ('CMV BTL', 26, 'PINTURA', 'BTL', 32),
  ('CMV BTL', 27, 'MATERIALES', 'BTL', 33),
  ('CMV BTL', 28, 'MANTENIMIENTO DE DEPOSITO', 'BTL', 34),
  ('CMV BTL', 29, 'LAVADO DE UNIFORMES', 'BTL', 35),
  ('CMV PROYECTOS ESPECIALES', 1, 'PLAN DE MEDIOS', 'PE', 36),
  ('CMV PROYECTOS ESPECIALES', 2, 'VIA PUBLICA', 'PE', 37),
  ('CMV PROYECTOS ESPECIALES', 3, 'MERCHANDISING', 'PE', 38),
  ('CMV PROYECTOS ESPECIALES', 4, 'FLETES/ ENVIOS', 'PE', 39),
  ('CMV PROYECTOS ESPECIALES', 5, 'STANDS/ GONDOLAS/ ISLAS', 'PE', 40),
  ('CMV PROYECTOS ESPECIALES', 6, 'MERCADERIA DE REVENTA', 'PE', 41),
  ('CMV PROYECTOS ESPECIALES', 7, 'CARTELERIA/ PLOTEOS', 'PE', 42),
  ('CMV PROYECTOS ESPECIALES', 8, 'GRAFICA', 'PE', 43),
  ('CMV PROYECTOS ESPECIALES', 9, 'VIATICOS Y MOVILIDAD', 'PE', 44),
  ('CMV PROYECTOS ESPECIALES', 10, 'VARIOS', 'PE', 45),
  ('CMV PROYECTOS ESPECIALES', 11, 'ELEMENTOS STAND', 'PE', 46),
  ('CMV PROYECTOS ESPECIALES', 12, 'KM RECORRIDOS', 'PE', 47),
  ('CMV PROYECTOS ESPECIALES', 13, 'TECNICA', 'PE', 48),
  ('CMV AGENCIA', 1, 'BIDONES', 'AG', 49),
  ('CMV AGENCIA', 2, 'ALQUILER DISPENSER', 'AG', 50),
  ('CMV AGENCIA', 3, 'ARTICULOS DE LIMPIEZA', 'AG', 51),
  ('CMV AGENCIA', 4, 'ARTICULOS OFICINA', 'AG', 52),
  ('CMV AGENCIA', 5, 'DISTRIBUIDORA', 'AG', 53),
  ('CMV AGENCIA', 6, 'MERCADO LIBRE', 'AG', 54),
  ('CMV AGENCIA', 7, 'OTROS VARIOS AGENCIA', 'AG', 55),
  ('CMV AGENCIA', 8, 'OTROS VARIOS DISTRIBUIDORA', 'AG', 56),
  ('CMV AGENCIA', 9, 'VIATICOS Y MOBILIDAD AGENCIA', 'AG', 57),
  ('CMV AGENCIA', 10, 'MANTENIMIENTO DE CHOPERAS', 'AG', 58),
  ('CMV AGENCIA', 11, 'SERVICIOS AGENCIA', 'AG', 59)
) as v(cuenta, subcuenta, nombre, prefijo, orden)
left join public.areas a on a.prefijo = v.prefijo
on conflict (cuenta, subcuenta) do nothing;

create table if not exists public.facturas_compra (
  id uuid primary key default gen_random_uuid(),
  proveedor_id uuid references public.proveedores(id) on delete set null,
  proveedor_nombre text not null,
  tipo text not null default 'A',
  numero text not null,
  fecha date not null,
  percepciones numeric(14,2) not null default 0,
  observaciones text,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create index if not exists facturas_compra_fecha_idx on public.facturas_compra (fecha desc);

create table if not exists public.facturas_compra_items (
  id uuid primary key default gen_random_uuid(),
  factura_id uuid not null references public.facturas_compra(id) on delete cascade,
  orden int not null default 0,
  cuenta_id uuid references public.cuentas_sigma(id) on delete set null,
  descripcion text not null default '',
  neto numeric(14,2) not null default 0,
  iva_pct numeric(5,2) not null default 21,
  -- A qué presupuesto (y línea) pertenece. Vacío con una cuenta de Agencia = gasto general.
  presupuesto_id uuid references public.presupuestos(id) on delete set null,
  linea_id uuid references public.presupuesto_lineas(id) on delete set null
);
create index if not exists facturas_compra_items_factura_idx on public.facturas_compra_items (factura_id);
create index if not exists facturas_compra_items_presupuesto_idx on public.facturas_compra_items (presupuesto_id);

create table if not exists public.facturas_compra_cuotas (
  id uuid primary key default gen_random_uuid(),
  factura_id uuid not null references public.facturas_compra(id) on delete cascade,
  numero int not null,
  vencimiento date,
  importe numeric(14,2) not null default 0,
  pagada boolean not null default false,
  fecha_pago date
);
create index if not exists facturas_compra_cuotas_factura_idx on public.facturas_compra_cuotas (factura_id);

do $$
declare t text;
begin
  foreach t in array array['cuentas_sigma', 'facturas_compra', 'facturas_compra_items', 'facturas_compra_cuotas'] loop
    execute format('alter table public.%I enable row level security', t);
    if not exists (select 1 from pg_policies where schemaname = 'public' and tablename = t and policyname = 'autenticados') then
      execute format('create policy "autenticados" on public.%I for all to authenticated using (true) with check (true)', t);
    end if;
  end loop;
end $$;

notify pgrst, 'reload schema';
