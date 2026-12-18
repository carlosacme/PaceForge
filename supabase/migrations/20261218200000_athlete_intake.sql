-- Ficha de ingreso del atleta: cuestionario inicial + consentimiento.
create table if not exists public.athlete_intake (
  athlete_id bigint primary key references public.athletes(id) on delete cascade,
  goal text,
  target_race text,
  target_date date,
  days_per_week integer check (days_per_week between 1 and 7),
  weekly_km integer check (weekly_km between 0 and 300),
  recent_result text,
  injuries text,
  health_notes text,
  consent_version text,
  consent_at timestamptz,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
alter table public.athlete_intake enable row level security;

create policy "Atleta y coach ven la ficha de ingreso" on public.athlete_intake
  for select using (
    exists (select 1 from public.athletes a where a.id = athlete_intake.athlete_id and (a.user_id = auth.uid() or a.coach_id = auth.uid()))
    or public.is_admin()
  );
create policy "Atleta crea su ficha de ingreso" on public.athlete_intake
  for insert with check (
    exists (select 1 from public.athletes a where a.id = athlete_intake.athlete_id and a.user_id = auth.uid())
  );
create policy "Atleta edita su ficha de ingreso" on public.athlete_intake
  for update using (
    exists (select 1 from public.athletes a where a.id = athlete_intake.athlete_id and a.user_id = auth.uid())
  );
