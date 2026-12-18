-- "No me siento al 100 %": el atleta pide ajustar su plan (enfermo, molestia,
-- viaje, semana pesada) y el coach lo aplica o lo descarta.
create table if not exists public.athlete_adjust_requests (
  id bigint generated always as identity primary key,
  athlete_id bigint not null references public.athletes(id) on delete cascade,
  reason text not null check (reason in ('sick', 'pain', 'travel', 'busy')),
  days integer not null check (days between 1 and 21),
  note text,
  status text not null default 'pending' check (status in ('pending', 'applied', 'dismissed')),
  created_at timestamptz not null default now(),
  resolved_at timestamptz
);
create index if not exists athlete_adjust_requests_athlete_idx on public.athlete_adjust_requests (athlete_id, created_at desc);
alter table public.athlete_adjust_requests enable row level security;

create policy "Atleta y coach ven pedidos de ajuste" on public.athlete_adjust_requests
  for select using (
    exists (select 1 from public.athletes a where a.id = athlete_adjust_requests.athlete_id and (a.user_id = auth.uid() or a.coach_id = auth.uid()))
    or public.is_admin()
  );
create policy "Atleta crea su pedido de ajuste" on public.athlete_adjust_requests
  for insert with check (
    exists (select 1 from public.athletes a where a.id = athlete_adjust_requests.athlete_id and a.user_id = auth.uid())
  );
create policy "Coach resuelve pedidos de ajuste" on public.athlete_adjust_requests
  for update using (
    exists (select 1 from public.athletes a where a.id = athlete_adjust_requests.athlete_id and a.coach_id = auth.uid())
    or public.is_admin()
  );
