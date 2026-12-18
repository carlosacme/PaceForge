-- Notas privadas del coach por atleta. El atleta nunca las ve.
create table if not exists public.coach_notes (
  athlete_id bigint not null references public.athletes(id) on delete cascade,
  coach_id uuid not null default auth.uid(),
  body text not null default '',
  updated_at timestamptz not null default now(),
  primary key (athlete_id, coach_id)
);
alter table public.coach_notes enable row level security;

create policy "Coach gestiona sus notas privadas" on public.coach_notes
  for all using (coach_id = auth.uid())
  with check (
    coach_id = auth.uid()
    and exists (select 1 from public.athletes a where a.id = coach_notes.athlete_id and a.coach_id = auth.uid())
  );
