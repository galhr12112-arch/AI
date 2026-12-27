-- SPOTTER AI schema.
--
-- User content is stored as versioned documents. The app is local-first: the phone is the
-- source of truth while training, and the server's job is durable backup, multi-device sync
-- and entitlement checks. One narrow table with strict policies is easier to secure and sync
-- than a dozen, and `data` stays queryable through jsonb.

create table public.user_documents (
  user_id uuid not null references auth.users (id) on delete cascade,
  collection text not null check (collection in ('profile', 'gym', 'plan', 'workout', 'checkin', 'usage')),
  id text not null check (length(id) between 1 and 64),
  data jsonb not null default '{}'::jsonb check (jsonb_typeof(data) = 'object' and pg_column_size(data) < 200000),
  deleted boolean not null default false,
  -- Client edit time in epoch milliseconds. Decides last-write-wins.
  updated_at bigint not null,
  -- Server order. Clients pull everything after the last seq they saw.
  seq bigint not null,
  primary key (user_id, collection, id)
);
create index user_documents_pull on public.user_documents (user_id, seq);
create sequence public.user_documents_seq;

create table public.entitlements (
  user_id uuid primary key references auth.users (id) on delete cascade,
  is_pro boolean not null default false,
  expires_at timestamptz,
  product_id text,
  updated_at timestamptz not null default now()
);

create table public.coach_usage (
  user_id uuid not null references auth.users (id) on delete cascade,
  day date not null,
  messages integer not null default 0,
  primary key (user_id, day)
);

-- Opt-in product analytics. No user id, device id, IP or free text: a random install id and
-- an allow-listed event name are all we need to see whether features work.
create table public.analytics_events (
  id bigint generated always as identity primary key,
  install_id uuid not null,
  name text not null check (name in (
    'onboarding_completed', 'workout_started', 'workout_completed', 'smart_swap', 'adapt_time', 'adapt_crowded',
    'adapt_easier', 'adapt_equipment', 'week_reorganized', 'checkin_completed', 'coach_message', 'paywall_viewed',
    'purchase_completed', 'import_completed', 'rep_counter_used')),
  app_version text not null check (length(app_version) <= 20),
  created_at timestamptz not null default now()
);

create table public.waitlist (
  email text primary key check (length(email) <= 254 and email ~* '^[^@\s]+@[^@\s]+\.[^@\s]+$'),
  created_at timestamptz not null default now()
);

alter table public.user_documents enable row level security;
alter table public.entitlements enable row level security;
alter table public.coach_usage enable row level security;
alter table public.analytics_events enable row level security;
alter table public.waitlist enable row level security;

-- Supabase grants broadly by default. Start from nothing and add back only what is needed.
revoke all on all tables in schema public from anon, authenticated;
revoke all on all sequences in schema public from anon, authenticated;
grant select on public.user_documents, public.entitlements, public.coach_usage to authenticated;
grant insert (install_id, name, app_version) on public.analytics_events to anon, authenticated;
grant insert (email) on public.waitlist to anon, authenticated;

create policy "read own documents" on public.user_documents for select to authenticated using ((select auth.uid()) = user_id);
create policy "read own entitlement" on public.entitlements for select to authenticated using ((select auth.uid()) = user_id);
create policy "read own coach usage" on public.coach_usage for select to authenticated using ((select auth.uid()) = user_id);
create policy "append analytics" on public.analytics_events for insert to anon, authenticated with check (true);
create policy "join waitlist" on public.waitlist for insert to anon, authenticated with check (true);

-- All document writes go through here. Security definer so clients never hold write grants;
-- the user id always comes from the verified token and never from the payload.
create function public.sync_push(docs jsonb) returns table (collection text, id text, accepted boolean, updated_at bigint)
language plpgsql security definer set search_path = '' as $$
declare
  uid uuid := auth.uid();
  d jsonb;
  ts bigint;
  -- A phone with a wrong clock must not be able to win every future conflict.
  max_ts bigint := (extract(epoch from now()) * 1000)::bigint + 300000;
  n integer;
begin
  if uid is null then raise exception 'not authenticated' using errcode = '28000'; end if;
  if jsonb_typeof(docs) <> 'array' or jsonb_array_length(docs) > 200 then
    raise exception 'expected an array of at most 200 documents' using errcode = '22023';
  end if;
  -- Serialise pushes per user so seq values become visible in order and pulls can't skip one.
  perform pg_catalog.pg_advisory_xact_lock(pg_catalog.hashtextextended(uid::text, 0));

  for d in select value from pg_catalog.jsonb_array_elements(docs) loop
    ts := least((d ->> 'updated_at')::bigint, max_ts);
    insert into public.user_documents as t (user_id, collection, id, data, deleted, updated_at, seq)
    values (uid, d ->> 'collection', d ->> 'id',
            case when coalesce((d ->> 'deleted')::boolean, false) then '{}'::jsonb else d -> 'data' end,
            coalesce((d ->> 'deleted')::boolean, false), ts, nextval('public.user_documents_seq'))
    on conflict on constraint user_documents_pkey do update
      set data = excluded.data, deleted = excluded.deleted, updated_at = excluded.updated_at, seq = excluded.seq
      where excluded.updated_at >= t.updated_at;
    get diagnostics n = row_count;
    collection := d ->> 'collection';
    id := d ->> 'id';
    accepted := n > 0;
    updated_at := ts;
    return next;
  end loop;
end $$;
revoke all on function public.sync_push(jsonb) from public, anon;
grant execute on function public.sync_push(jsonb) to authenticated;

-- Atomic daily allowance for the cloud coach. Service role only.
create function public.consume_coach_message(p_user uuid, p_limit integer) returns boolean
language plpgsql security definer set search_path = '' as $$
declare n integer;
begin
  insert into public.coach_usage as u (user_id, day, messages) values (p_user, (now() at time zone 'utc')::date, 1)
  on conflict (user_id, day) do update set messages = u.messages + 1 where u.messages < p_limit
  returning u.messages into n;
  return n is not null;
end $$;
revoke all on function public.consume_coach_message(uuid, integer) from public, anon, authenticated;
grant execute on function public.consume_coach_message(uuid, integer) to service_role;
