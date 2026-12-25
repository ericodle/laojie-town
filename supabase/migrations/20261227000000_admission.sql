-- The room needs to know who the admin is, so a host can't ask them to leave.
create or replace function public.enter_place(place uuid) returns jsonb
language sql stable security invoker set search_path = '' as $$
  select jsonb_build_object('id', p.id, 'name', p.name, 'host', p.is_host, 'admin', p.is_admin, 'look', p.look)
  from public.profiles p
  where p.id = (select auth.uid()) and not p.is_banned
    and exists (select 1 from public.places where id = enter_place.place)
$$;
