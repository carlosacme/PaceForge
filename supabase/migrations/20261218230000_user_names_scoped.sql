-- user_names (0045) devolvía el nombre de TODOS los usuarios a cualquier
-- usuario con sesión. Se acota a quienes tienen relación con quien consulta:
-- uno mismo, coaches/admin (autores de biblioteca, planes y retos), sus
-- atletas, su coach y compañeros del mismo coach, staff, compañeros de reto y
-- compradores de sus planes. Admin sigue viendo todos.
-- Sigue con security_invoker = off: profiles está cerrada por RLS (0045) y la
-- vista solo expone user_id y name.
create or replace view public.user_names with (security_invoker = off) as
select p.user_id, p.name
from public.profiles p
where auth.uid() is not null and (
  p.user_id = auth.uid()
  or p.role in ('coach', 'admin')
  or public.is_admin()
  or exists (select 1 from public.athletes a where a.user_id = p.user_id and a.coach_id = auth.uid())
  or exists (
    select 1 from public.athletes a1 join public.athletes a2 on a1.coach_id = a2.coach_id
    where a1.user_id = auth.uid() and a2.user_id = p.user_id
  )
  or exists (
    select 1 from public.staff_athletes sa join public.athletes a on a.id = sa.athlete_id
    where sa.staff_id = auth.uid() and a.user_id = p.user_id
  )
  or exists (
    select 1 from public.coach_staff cs
    where (cs.coach_id = auth.uid() and cs.staff_id = p.user_id) or (cs.staff_id = auth.uid() and cs.coach_id = p.user_id)
  )
  or exists (
    select 1 from public.challenge_participants c1 join public.challenge_participants c2 on c1.challenge_id = c2.challenge_id
    where c1.user_id = auth.uid() and c2.user_id = p.user_id
  )
  or exists (select 1 from public.plan_purchases pp where pp.buyer_user_id = p.user_id and pp.coach_id = auth.uid())
);

revoke all on public.user_names from public;
grant select on public.user_names to authenticated;
