-- Personal: liquidación de ayudantes (semanal, con las horas de Connecteam), promotoras (quincenal, a mano) y
-- fijos (mensual, horas fijas contra trabajadas). Cada trabajo se imputa a un presupuesto, a activaciones estándar
-- (de un cliente) o a agencia (interno), y la liquidación sale como factura de compra (empresa 0003) para Sigma.

create table if not exists public.personal (
  id uuid primary key default gen_random_uuid(),
  nombre text not null unique,
  tipo text not null default 'ayudante' check (tipo in ('ayudante', 'promotora', 'fijo')),
  sede text not null default 'tucuman' check (sede in ('tucuman', 'salta')),
  precio_hora numeric(14,2),             -- vacío = el precio general de su tipo
  horas_fijas numeric(8,2),              -- fijos: horas fijas por mes
  cuil text,
  cbu text,
  alias text,
  titular text,                          -- si la cuenta no es de la persona
  telefono text,
  nota text,
  connecteam text[] not null default '{}', -- cómo aparece en el reporte de Connecteam
  activo boolean not null default true,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

-- Turnos fichados (del reporte de Connecteam). La persona se busca por el nombre de Connecteam.
create table if not exists public.personal_turnos (
  id uuid primary key default gen_random_uuid(),
  connecteam_nombre text not null,
  fecha date not null,
  entrada text not null default '',
  salida text not null default '',
  horas numeric(8,2) not null,
  nota text,
  ubicacion text,
  created_at timestamptz not null default now(),
  unique (connecteam_nombre, fecha, entrada)
);
create index if not exists personal_turnos_fecha_idx on public.personal_turnos (fecha);

-- Una semana (ayudantes), quincena (promotoras) o mes (fijos) de una sede.
create table if not exists public.personal_periodos (
  id uuid primary key default gen_random_uuid(),
  clase text not null check (clase in ('ayudantes', 'promotoras', 'fijos')),
  sede text not null check (sede in ('tucuman', 'salta')),
  desde date not null,
  hasta date not null,
  factura_id uuid references public.facturas_compra(id) on delete set null,
  created_at timestamptz not null default now(),
  unique (clase, sede, desde)
);

-- Qué hizo cada persona y a qué va: un presupuesto, o (sin presupuesto) activaciones estándar o agencia (interno).
create table if not exists public.personal_trabajos (
  id uuid primary key default gen_random_uuid(),
  periodo_id uuid not null references public.personal_periodos(id) on delete cascade,
  persona_id uuid not null references public.personal(id) on delete cascade,
  orden int not null default 0,
  detalle text not null default '',
  horas numeric(8,2) not null default 0,
  presupuesto_id uuid references public.presupuestos(id) on delete set null,
  destino text check (destino in ('activaciones', 'agencia')),
  cliente_id uuid references public.clientes(id) on delete set null -- activaciones estándar: de qué cliente
);
-- Por si la tabla ya estaba creada (SQL corrido antes de sumar el cliente).
alter table public.personal_trabajos add column if not exists cliente_id uuid references public.clientes(id) on delete set null;
create index if not exists personal_trabajos_periodo_idx on public.personal_trabajos (periodo_id);
create index if not exists personal_trabajos_presupuesto_idx on public.personal_trabajos (presupuesto_id);

-- El pago de cada persona en un período (y, para los fijos, sus horas fijas de ese mes).
create table if not exists public.personal_pagos (
  periodo_id uuid not null references public.personal_periodos(id) on delete cascade,
  persona_id uuid not null references public.personal(id) on delete cascade,
  horas_fijas numeric(8,2),
  pagado_fecha date,
  pagado_con text,
  importe numeric(14,2),
  primary key (periodo_id, persona_id)
);

-- Filas de compras que no son de un presupuesto pero tampoco quedan "sin asignar": activaciones estándar o agencia.
alter table public.facturas_compra_items add column if not exists destino text check (destino in ('activaciones', 'agencia'));
alter table public.facturas_compra_items add column if not exists cliente_id uuid references public.clientes(id) on delete set null;

do $$
declare t text;
begin
  foreach t in array array['personal', 'personal_turnos', 'personal_periodos', 'personal_trabajos', 'personal_pagos'] loop
    execute format('alter table public.%I enable row level security', t);
    if not exists (select 1 from pg_policies where schemaname = 'public' and tablename = t and policyname = 'autenticados') then
      execute format('create policy "autenticados" on public.%I for all to authenticated using (true) with check (true)', t);
    end if;
  end loop;
end $$;

notify pgrst, 'reload schema';
