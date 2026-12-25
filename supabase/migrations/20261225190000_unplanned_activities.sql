-- Carreras del reloj que no coinciden con ningún entreno programado.
-- Las escribe el servidor (webhook de intervals.icu); atleta y coach las leen.
create table if not exists public.unplanned_activities (
  id bigint generated always as identity primary key,
  athlete_id bigint not null references public.athletes(id) on delete cascade,
  activity_id text not null unique,
  activity_date date not null,
  name text,
  sport text,
  distance_km numeric(7,2),
  duration_min integer,
  avg_pace_s integer,
  avg_hr integer,
  max_hr integer,
  elevation_m integer,
  started_at timestamptz,
  created_at timestamptz not null default now()
);
create index if not exists unplanned_activities_athlete_date_idx on public.unplanned_activities (athlete_id, activity_date desc);
alter table public.unplanned_activities enable row level security;

create policy "Atleta y coach ven las carreras sin programar" on public.unplanned_activities
  for select using (
    exists (
      select 1 from public.athletes a
      where a.id = unplanned_activities.athlete_id
        and (a.user_id = (select auth.uid()) or a.coach_id = (select auth.uid()))
    )
    or public.is_admin()
  );
