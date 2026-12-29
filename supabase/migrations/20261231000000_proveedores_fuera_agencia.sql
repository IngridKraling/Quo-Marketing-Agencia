-- Estado de cuenta: proveedores de Sigma que no son de la agencia (del otro negocio de la empresa 0001) y se ocultan.
alter table public.proveedores add column if not exists fuera_agencia boolean not null default false;
notify pgrst, 'reload schema';
