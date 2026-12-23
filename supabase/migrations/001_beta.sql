-- Run once as the project owner in a dedicated Supabase project.
begin;
create role shortlist_app login nosuperuser nocreatedb nocreaterole noinherit nobypassrls;
create schema shortlist;
revoke all on schema shortlist from public;
grant usage on schema shortlist to shortlist_app;

create table shortlist.invites(email text primary key check (email=lower(email)), enabled boolean not null default true);
create table shortlist.sessions(
 digest text primary key check(length(digest)=64),
 owner uuid not null references auth.users(id) on delete cascade,
 expires timestamptz not null default (now()+interval '8 hours')
);
create index sessions_owner on shortlist.sessions(owner);
create table shortlist.accounts(
 owner uuid primary key references auth.users(id) on delete cascade,
 consent_at timestamptz,
 payload jsonb not null default '{}' check(jsonb_typeof(payload)='object' and octet_length(payload::text)<=16777216),
 usage_day date, requests int not null default 0, tokens int not null default 0
);
create table shortlist.feedback(
 id bigint generated always as identity primary key,
 owner uuid not null references shortlist.accounts(owner) on delete cascade,
 category text not null, message text not null check(length(message) between 1 and 2000),
 created_at timestamptz not null default now()
);
create index feedback_owner on shortlist.feedback(owner);

-- No direct session or invite table access from browser or runtime roles.
create function shortlist.invited(address text) returns boolean language sql stable security definer set search_path='' as $$
 select exists(select from shortlist.invites where email=lower(address) and enabled)
$$;
-- Dedicated beta project only. Reject uninvited Auth creation as well as sign-in.
create function shortlist.check_signup() returns trigger language plpgsql security definer set search_path='' as $$
begin
 if not shortlist.invited(new.email) then raise exception 'Registration unavailable'; end if;
 return new;
end $$;
create trigger shortlist_invite before insert on auth.users for each row execute function shortlist.check_signup();
create function shortlist.issue(uid uuid, token_hash text) returns boolean language plpgsql security definer set search_path='' as $$
begin
 if not exists(select from auth.users u where u.id=uid and u.email_confirmed_at is not null and shortlist.invited(u.email)) then return false; end if;
 delete from shortlist.sessions where expires<=now();
 insert into shortlist.sessions(digest,owner) values(token_hash,uid);
 return true;
end $$;
create function shortlist.identity() returns uuid language sql stable security definer set search_path='' as $$
 select s.owner from shortlist.sessions s join auth.users u on u.id=s.owner
 where s.digest=current_setting('shortlist.digest',true) and s.expires>now()
 and u.email_confirmed_at is not null and shortlist.invited(u.email)
$$;
create function shortlist.logout() returns void language sql security definer set search_path='' as $$
 delete from shortlist.sessions where digest=current_setting('shortlist.digest',true)
$$;
create function shortlist.erase() returns void language plpgsql security definer set search_path='' as $$
declare uid uuid:=shortlist.identity();
begin
 if uid is null then raise exception 'session expired'; end if;
 delete from shortlist.invites where email=(select lower(email) from auth.users where id=uid);
 delete from auth.users where id=uid;
end $$;
revoke all on all functions in schema shortlist from public;
grant execute on function shortlist.invited(text),shortlist.issue(uuid,text),shortlist.identity(),shortlist.logout(),shortlist.erase() to shortlist_app;
alter table shortlist.accounts enable row level security;
alter table shortlist.accounts force row level security;
alter table shortlist.feedback enable row level security;
alter table shortlist.feedback force row level security;
create policy own_account on shortlist.accounts for all to shortlist_app
 using(owner=(select shortlist.identity())) with check(owner=(select shortlist.identity()));
create policy own_feedback on shortlist.feedback for all to shortlist_app
 using(owner=(select shortlist.identity())) with check(owner=(select shortlist.identity()));
grant select,insert,update on shortlist.accounts to shortlist_app;
grant select,insert on shortlist.feedback to shortlist_app;
grant usage on all sequences in schema shortlist to shortlist_app;
commit;
