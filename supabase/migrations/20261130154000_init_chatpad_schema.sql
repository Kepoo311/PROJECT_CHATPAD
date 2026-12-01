-- ChatPad initial schema: contacts, messages, triggers, RLS, Realtime, and default seed

create extension if not exists pgcrypto;

-- 1. Contacts / Rooms table
create table if not exists public.contacts (
  id uuid primary key default gen_random_uuid(),
  name text not null,
  icon text not null default '📝',
  is_pinned boolean not null default false,
  is_locked boolean not null default false,
  last_message_at timestamptz not null default now(),
  created_at timestamptz not null default now()
);

-- 2. Messages stream table
create table if not exists public.messages (
  id uuid primary key default gen_random_uuid(),
  contact_id uuid not null references public.contacts(id) on delete cascade,
  content text not null,
  type text not null default 'note' check (type in ('note', 'todo', 'idea', 'code', 'link')),
  is_completed boolean not null default false,
  is_priority boolean not null default false,
  is_pinned boolean not null default false,
  is_edited boolean not null default false,
  reply_to_id uuid null references public.messages(id) on delete set null,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  deleted_at timestamptz null
);

-- Indexes for fast room sorting, message stream queries, filtering, and thread lookups
create index if not exists idx_contacts_sort
  on public.contacts (is_pinned desc, last_message_at desc);

create index if not exists idx_messages_contact_created
  on public.messages (contact_id, created_at asc);

create index if not exists idx_messages_contact_pinned
  on public.messages (contact_id)
  where is_pinned = true and deleted_at is null;

create index if not exists idx_messages_contact_active_todo
  on public.messages (contact_id)
  where type = 'todo' and is_completed = false and deleted_at is null;

create index if not exists idx_messages_reply_to
  on public.messages (reply_to_id)
  where reply_to_id is not null;

-- Keep messages.updated_at current on every update
create or replace function public.handle_messages_updated_at()
returns trigger
language plpgsql
as $$
begin
  new.updated_at = now();
  return new;
end;
$$;

drop trigger if exists set_messages_updated_at on public.messages;
create trigger set_messages_updated_at
  before update on public.messages
  for each row
  execute function public.handle_messages_updated_at();

-- Keep parent contact's last_message_at updated when a new message arrives
create or replace function public.handle_contact_last_message_at()
returns trigger
language plpgsql
as $$
begin
  update public.contacts
  set last_message_at = greatest(last_message_at, coalesce(new.created_at, now()))
  where id = new.contact_id;
  return new;
end;
$$;

drop trigger if exists touch_contact_last_message_at on public.messages;
create trigger touch_contact_last_message_at
  after insert on public.messages
  for each row
  execute function public.handle_contact_last_message_at();

-- Permissions & Row Level Security (personal single-owner sync across Desktop & Mobile)
alter table public.contacts enable row level security;
alter table public.messages enable row level security;

grant select, insert, update, delete on table public.contacts to anon, authenticated, service_role;
grant select, insert, update, delete on table public.messages to anon, authenticated, service_role;

drop policy if exists "contacts_full_access" on public.contacts;
create policy "contacts_full_access"
  on public.contacts
  for all
  to anon, authenticated
  using (true)
  with check (true);

drop policy if exists "messages_full_access" on public.messages;
create policy "messages_full_access"
  on public.messages
  for all
  to anon, authenticated
  using (true)
  with check (true);

-- Full replica identity so Realtime UPDATE/DELETE events include previous column values
alter table public.contacts replica identity full;
alter table public.messages replica identity full;

-- Enable Supabase Realtime on contacts and messages
do $$
begin
  if not exists (
    select 1
    from pg_publication_tables
    where pubname = 'supabase_realtime'
      and schemaname = 'public'
      and tablename = 'contacts'
  ) then
    alter publication supabase_realtime add table public.contacts;
  end if;

  if not exists (
    select 1
    from pg_publication_tables
    where pubname = 'supabase_realtime'
      and schemaname = 'public'
      and tablename = 'messages'
  ) then
    alter publication supabase_realtime add table public.messages;
  end if;
end;
$$;

-- Seed default contact: Quick Inbox
insert into public.contacts (name, icon, is_pinned, is_locked)
select 'Quick Inbox', '📌', true, false
where not exists (
  select 1 from public.contacts where name = 'Quick Inbox'
);
