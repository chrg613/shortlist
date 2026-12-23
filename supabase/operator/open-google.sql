-- Optional on a dedicated beta project after 001_beta.sql.
-- Keep existing invitations and explicit blocks. Only Auth sets app metadata.
begin;
create or replace function shortlist.check_signup() returns trigger
language plpgsql security definer set search_path='' as $$
begin
 if nullif(trim(new.email),'') is null or not coalesce(
   (select enabled from shortlist.invites where email=lower(new.email)),
   new.raw_app_meta_data->>'provider'='google', false
 ) then raise exception 'Registration unavailable'; end if;
 return new;
end $$;

create or replace function shortlist.invited(address text) returns boolean
language sql stable security definer set search_path='' as $$
 select coalesce(
   (select enabled from shortlist.invites where email=lower(address)),
   exists(select from auth.users u where lower(u.email)=lower(address)
     and u.email_confirmed_at is not null and u.raw_app_meta_data->>'provider'='google')
 )
$$;
commit;
