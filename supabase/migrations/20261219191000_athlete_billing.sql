-- Cuota mensual que el coach cobra a cada atleta (fuera de la app) y sus pagos.
create table if not exists public.athlete_billing (
  athlete_id bigint primary key references public.athletes(id) on delete cascade,
  coach_id uuid not null default auth.uid(),
  amount integer not null check (amount > 0),
  currency text not null default 'COP',
  due_day integer not null check (due_day between 1 and 28),
  remind_days integer not null default 3 check (remind_days between 0 and 10),
  active boolean not null default true,
  note text,
  since_period text not null default to_char(now() at time zone 'America/Bogota', 'YYYY-MM') check (since_period ~ '^\d{4}-\d{2}$'),
  updated_at timestamptz not null default now()
);
create table if not exists public.athlete_payments (
  id bigint generated always as identity primary key,
  athlete_id bigint not null references public.athletes(id) on delete cascade,
  coach_id uuid not null default auth.uid(),
  period text not null check (period ~ '^\d{4}-\d{2}$'),
  amount integer,
  paid_at timestamptz not null default now(),
  unique (athlete_id, period)
);
alter table public.athlete_billing enable row level security;
alter table public.athlete_payments enable row level security;

-- El coach gestiona la cuota y los pagos de SUS atletas.
create policy "Coach gestiona la cuota de sus atletas" on public.athlete_billing
  for all using (coach_id = auth.uid())
  with check (
    coach_id = auth.uid()
    and exists (select 1 from public.athletes a where a.id = athlete_billing.athlete_id and a.coach_id = auth.uid())
  );
create policy "Coach gestiona los pagos de sus atletas" on public.athlete_payments
  for all using (coach_id = auth.uid())
  with check (
    coach_id = auth.uid()
    and exists (select 1 from public.athletes a where a.id = athlete_payments.athlete_id and a.coach_id = auth.uid())
  );
-- El atleta solo ve su cuota y sus pagos.
create policy "Atleta ve su cuota" on public.athlete_billing
  for select using (exists (select 1 from public.athletes a where a.id = athlete_billing.athlete_id and a.user_id = auth.uid()));
create policy "Atleta ve sus pagos" on public.athlete_payments
  for select using (exists (select 1 from public.athletes a where a.id = athlete_payments.athlete_id and a.user_id = auth.uid()));
