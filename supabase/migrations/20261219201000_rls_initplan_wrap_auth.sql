
-- Rendimiento RLS: auth.uid()/auth.jwt()/auth.role() envueltos en (select ...)
-- para que Postgres los evalúe una vez por consulta y no por fila.
-- Mismo significado; solo cambia el plan. ALTER POLICY no borra la política.
do $$
declare r record; nq text; nc text; stmt text;
begin
  for r in
    select schemaname, tablename, policyname, qual, with_check
    from pg_policies
    where schemaname = 'public'
      and (qual ~ 'auth\.(uid|jwt|role)\(\)' or with_check ~ 'auth\.(uid|jwt|role)\(\)')
  loop
    nq := case when r.qual is null then null
               else regexp_replace(r.qual, '(?<!SELECT )auth\.(uid|jwt|role)\(\)', '(select auth.\1())', 'g') end;
    nc := case when r.with_check is null then null
               else regexp_replace(r.with_check, '(?<!SELECT )auth\.(uid|jwt|role)\(\)', '(select auth.\1())', 'g') end;
    if nq is not distinct from r.qual and nc is not distinct from r.with_check then
      continue;
    end if;
    stmt := format('alter policy %I on %I.%I', r.policyname, r.schemaname, r.tablename);
    if nq is not null then stmt := stmt || format(' using (%s)', nq); end if;
    if nc is not null then stmt := stmt || format(' with check (%s)', nc); end if;
    execute stmt;
  end loop;
end $$;
