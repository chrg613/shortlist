-- Restore the original access checks without deleting accounts.
begin;
create or replace function shortlist.invited(address text) returns boolean language sql stable security definer set search_path='' as $$
 select exists(select from shortlist.invites where email=lower(address) and enabled)
$$;
-- Dedicated beta project only. Reject uninvited Auth creation as well as sign-in.
create or replace function shortlist.check_signup() returns trigger language plpgsql security definer set search_path='' as $$
begin
 if not shortlist.invited(new.email) then raise exception 'Registration unavailable'; end if;
 return new;
end $$;
commit;
