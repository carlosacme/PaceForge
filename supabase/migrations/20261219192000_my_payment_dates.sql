-- Fechas de pago del propio atleta (sin montos, notas ni método) para su
-- aviso de cuota. athlete_payments no es legible por el atleta.
create or replace function public.my_payment_dates(p_athlete_id bigint)
returns table (payment_date date, status text)
language sql
stable
security definer
set search_path = public
as $$
  select p.payment_date, p.status
  from public.athlete_payments p
  join public.athletes a on a.id = p.athlete_id
  where p.athlete_id = p_athlete_id
    and a.user_id = auth.uid()
    and p.payment_date >= (current_date - 120)
  order by p.payment_date desc
  limit 12;
$$;
revoke all on function public.my_payment_dates(bigint) from public, anon;
grant execute on function public.my_payment_dates(bigint) to authenticated;
