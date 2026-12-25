-- A town has up to five streets, and each street can have buildings to step into.
alter table public.places add column street uuid references public.places (id) on delete cascade;
create index places_street on public.places (street);

-- Places made before this were all streets; ones with a door back to the home street are its buildings.
update public.places b set street = h.id from public.places h
  where h.is_home and not b.is_home
    and exists (select 1 from jsonb_array_elements(case jsonb_typeof(b.data -> 'portals') when 'array' then b.data -> 'portals' else '[]' end) d where d ->> 'to' = h.id::text);

alter table public.places add constraint home_is_street check (not (is_home and street is not null));

create function public.check_streets() returns trigger
language plpgsql security definer set search_path = '' as $$
begin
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
create trigger check_streets after insert or update of street on public.places for each row execute function public.check_streets();
revoke execute on function public.check_streets() from public, anon, authenticated;
