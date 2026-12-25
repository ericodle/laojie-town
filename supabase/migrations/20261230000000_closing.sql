-- Guests from before towns became invite-only no longer get in. The host can let one back in under Residents.
update public.profiles p set is_banned = true from auth.users u where u.id = p.id and u.is_anonymous and not p.is_host;

-- A building is open only while its street is.
create function public.street_open(street uuid) returns boolean
language sql stable security definer set search_path = '' as
$$ select street_open.street is null or exists (select 1 from public.places p where p.id = street_open.street and p.is_published) $$;
revoke execute on function public.street_open(uuid) from public, anon;
grant execute on function public.street_open(uuid) to authenticated;
alter policy "read published places" on public.places
  using ((is_published and (select public.is_member()) and public.street_open(street)) or (select public.is_host()));

-- The limits apply to adding and moving places. Towns that were already over them can still edit what they have.
create or replace function public.check_streets() returns trigger
language plpgsql security definer set search_path = '' as $$
begin
  if tg_op = 'UPDATE' and new.street is not distinct from old.street then return null; end if;
  if new.street is null then
    if (select count(*) from public.places where street is null) > 5 then raise exception 'A town can have up to 5 streets'; end if;
  else
    if exists (select 1 from public.places where id = new.street and street is not null) or exists (select 1 from public.places where street = new.id) then
      raise exception 'A building has to be on a street';
    end if;
    if (select count(*) from public.places where street = new.street) > 8 then raise exception 'A street can have up to 8 buildings'; end if;
  end if;
  return null;
end $$;
