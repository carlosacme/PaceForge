-- Índices para llaves foráneas sin índice (sugeridos por el asesor de Supabase).
create index if not exists oauth_states_athlete_id_idx on public.oauth_states (athlete_id);
create index if not exists coaches_user_id_idx on public.coaches (user_id);
create index if not exists staff_athletes_athlete_id_idx on public.staff_athletes (athlete_id);
create index if not exists staff_athletes_coach_id_idx on public.staff_athletes (coach_id);
create index if not exists profiles_parent_coach_id_idx on public.profiles (parent_coach_id);
create index if not exists plan_purchases_plan_id_idx on public.plan_purchases (plan_id);
create index if not exists coach_staff_staff_id_idx on public.coach_staff (staff_id);
