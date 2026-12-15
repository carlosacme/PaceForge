-- Registro de ejecuciones de los crons (para el aviso diario si alguno falla
-- o no corre) y bucket privado para la copia de seguridad semanal.
-- Solo service_role: RLS activa y sin políticas.

create table if not exists public.cron_runs (
  id bigint generated always as identity primary key,
  job text not null,
  started_at timestamptz not null default now(),
  finished_at timestamptz,
  ok boolean,
  status int,
  error text
);
create index if not exists cron_runs_job_started_idx on public.cron_runs (job, started_at desc);
alter table public.cron_runs enable row level security;

insert into storage.buckets (id, name, public)
values ('backups', 'backups', false)
on conflict (id) do nothing;
