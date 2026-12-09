-- BBFM onboarding: its own home (Supabase project "bbfm-onboarding", London), separate from aiCortex.
-- Nothing here can be read from outside: every table has row security on and no policies,
-- so only the onboarding server (service role) reads or writes. The page can only add files.

create table if not exists public.applications (
  ref text primary key,
  company text not null,
  email text not null,
  signer text,
  mobile text,
  test boolean not null default false,
  outstanding text[] not null default '{}',
  outstanding_titles text[] not null default '{}',
  data jsonb not null default '{}'::jsonb,
  files jsonb not null default '[]'::jsonb,
  status text not null default 'Papers to follow',
  submitted_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  bbfm_mailed_at timestamptz,
  contractor_mailed_at timestamptz,
  ip text,
  log jsonb not null default '[]'::jsonb
);
create table if not exists public.later_docs (
  id bigserial primary key,
  ref text not null,
  company text,
  keys text[] not null default '{}',
  titles text,
  files jsonb not null default '[]'::jsonb,
  at timestamptz not null default now(),
  mailed_at timestamptz,
  ip text
);
-- BBFM's Microsoft 365 connection (one row). The secret and the sign-in are sealed by the server.
create table if not exists public.ms (
  id int primary key default 1 check (id = 1),
  tenant text, client_id text, secret_enc text, refresh_enc text,
  account text, send_from text default 'compliance@bbfm.co.uk',
  state text, state_at timestamptz, connected_at timestamptz, updated_at timestamptz
);
-- Where BBFM's copy goes. Change bbfm_to / bbfm_cc here.
create table if not exists public.settings (
  id int primary key default 1 check (id = 1),
  bbfm_to text not null default 'compliance@bbfm.co.uk',
  bbfm_cc text not null default ''
);
insert into public.settings (id) values (1) on conflict (id) do nothing;
create table if not exists public.sends (
  id bigserial primary key, at timestamptz not null default now(),
  kind text, ref text, to_addr text, ip text, ok boolean, err text
);
create index if not exists sends_at on public.sends (at);

alter table public.applications enable row level security;
alter table public.later_docs enable row level security;
alter table public.ms enable row level security;
alter table public.settings enable row level security;
alter table public.sends enable row level security;
revoke all on public.applications, public.later_docs, public.ms, public.settings, public.sends from anon, authenticated;

-- Files: the page may add PDFs, photos and Word files (15 MB each) into an application's own folder.
-- It can never read, change or remove one.
insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values ('files', 'files', false, 15728640,
        array['application/pdf', 'image/jpeg', 'image/png', 'image/webp', 'image/heic', 'image/heif',
              'application/msword', 'application/vnd.openxmlformats-officedocument.wordprocessingml.document', 'application/octet-stream'])
on conflict (id) do nothing;
drop policy if exists files_add on storage.objects;
create policy files_add on storage.objects for insert to anon
  with check (bucket_id = 'files' and name ~ '^BBFM-SC-[0-9A-Z-]{4,30}/[^/]{1,220}$');
