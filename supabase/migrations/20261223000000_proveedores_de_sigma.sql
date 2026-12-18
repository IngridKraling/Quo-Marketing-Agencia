-- Proveedores de Sigma: los del Catálogo pasan a tener su código y CUIT de Sigma (se sincronizan desde Catálogo ›
-- Proveedores). La tabla aparte proveedores_sigma ya no se usa. Se puede correr más de una vez.

alter table public.proveedores add column if not exists sigma_id text unique;
alter table public.proveedores add column if not exists cuit text;

drop table if exists public.proveedores_sigma;

notify pgrst, 'reload schema';
