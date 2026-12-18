-- Grupos de atletas del coach (ej. "Media de Bogotá") para asignar y ver la
-- semana de varios atletas a la vez.
create table if not exists public.athlete_groups (
  id bigint generated always as identity primary key,
  coach_id uuid not null default auth.uid(),
  name text not null check (length(trim(name)) between 1 and 60),
  athlete_ids bigint[] not null default '{}',
  created_at timestamptz not null default now()
);
create index if not exists athlete_groups_coach_idx on public.athlete_groups (coach_id);
alter table public.athlete_groups enable row level security;
create policy "Coach gestiona sus grupos" on public.athlete_groups
  for all using (coach_id = auth.uid()) with check (coach_id = auth.uid());
