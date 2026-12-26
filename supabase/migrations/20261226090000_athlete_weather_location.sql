-- Zona aproximada del atleta (redondeada a 0,1°, ~11 km) para que el coach vea
-- el clima donde entrena el atleta y no donde está el coach. La guarda la app
-- del atleta cuando consulta el clima; solo el atleta y su coach la leen.
create table if not exists public.athlete_weather_location (
  athlete_id bigint primary key references public.athletes(id) on delete cascade,
  lat numeric(4,1) not null check (lat between -90 and 90),
  lon numeric(5,1) not null check (lon between -180 and 180),
  updated_at timestamptz not null default now()
);
alter table public.athlete_weather_location enable row level security;

create policy "Atleta y coach ven la zona del clima" on public.athlete_weather_location
  for select using (
    exists (
      select 1 from public.athletes a
      where a.id = athlete_weather_location.athlete_id
        and (a.user_id = (select auth.uid()) or a.coach_id = (select auth.uid()))
    )
    or public.is_admin()
  );

-- El atleta solo puede guardar su propia zona, y siempre redondeada.
create or replace function public.set_my_weather_location(p_lat double precision, p_lon double precision)
returns void
language plpgsql
security definer
set search_path = public
as $$
begin
  if auth.uid() is null or p_lat is null or p_lon is null
     or p_lat < -90 or p_lat > 90 or p_lon < -180 or p_lon > 180 then
    return;
  end if;
  insert into public.athlete_weather_location (athlete_id, lat, lon, updated_at)
  select a.id, round(p_lat::numeric, 1), round(p_lon::numeric, 1), now()
  from public.athletes a
  where a.user_id = auth.uid()
  on conflict (athlete_id) do update
    set lat = excluded.lat, lon = excluded.lon, updated_at = excluded.updated_at;
end;
$$;
revoke all on function public.set_my_weather_location(double precision, double precision) from public, anon;
grant execute on function public.set_my_weather_location(double precision, double precision) to authenticated;
