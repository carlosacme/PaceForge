-- Historial de análisis de técnica (video). Solo métricas: el video no se guarda.
create table if not exists public.running_form_analyses (
  id bigint generated always as identity primary key,
  athlete_id bigint not null references public.athletes(id) on delete cascade,
  created_at timestamptz not null default now(),
  score integer check (score between 0 and 100),
  metrics jsonb not null default '[]'::jsonb,
  raw jsonb,
  height_cm integer check (height_cm between 100 and 250)
);
create index if not exists running_form_analyses_athlete_idx on public.running_form_analyses (athlete_id, created_at desc);
alter table public.running_form_analyses enable row level security;

create policy "Atleta y coach ven los análisis de técnica" on public.running_form_analyses
  for select using (
    exists (select 1 from public.athletes a where a.id = running_form_analyses.athlete_id and (a.user_id = auth.uid() or a.coach_id = auth.uid()))
    or public.is_admin()
  );
create policy "Atleta guarda sus análisis de técnica" on public.running_form_analyses
  for insert with check (
    exists (select 1 from public.athletes a where a.id = running_form_analyses.athlete_id and a.user_id = auth.uid())
  );
create policy "Atleta borra sus análisis de técnica" on public.running_form_analyses
  for delete using (
    exists (select 1 from public.athletes a where a.id = running_form_analyses.athlete_id and a.user_id = auth.uid())
  );
