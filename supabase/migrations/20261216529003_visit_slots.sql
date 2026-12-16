-- Outreach Hub, third migration: visit slots. Replaces the Slot Inventory sheet.
-- Draft for review. Do NOT run against the live project. Apply to the `outreach-hub` Supabase branch only, after 529001 and 529002.
--
-- Why the sheet goes away (Jay 2026-12-10: "there doesn't need to be a long sheet that I have to look at"):
--   The Slot Inventory was about 700 rows of pre-made 90 minute blocks, most of them Open, kept in order by a nightly sort that
--   scrambled the dates twice. This table keeps only windows that exist: offered, held, booked, blocked, or one someone added on
--   purpose. "What is open" is worked out from the calendars (free and busy) when you ask, never stored as a grid.
--
-- Decisions it follows:
--   1. All active admins read and write (is_admin()). Deletes need is_super_admin(); the app cancels instead of deleting.
--   2. A slot is a real date and a real start and end time. There is no separate "Day" column, so date and weekday can never disagree.
--   3. Travel and arrive-early minutes live on the slot, and a view finds clashes counting them (warns, never blocks).
--   4. Offered, hold, and booked need a school or an event name. Nothing is guessed on import: a row the importer is not sure of is
--      flagged needs_review.
--   5. The Outreach Google calendar stays the place people see events. gcal_event_id ties a slot to its event.

create table if not exists public.visit_slots (
  id uuid primary key default gen_random_uuid(),
  kind text not null default 'info session' check (kind in ('info session', 'tabling', 'fair', 'LiftOff', 'event', 'other')),
  status text not null default 'open' check (status in ('open', 'offered', 'hold', 'booked', 'blocked', 'cancelled')),
  slot_date date not null,
  starts_at time not null,
  ends_at time not null,
  org_id uuid references public.orgs (id) on delete set null,
  label text,                                   -- school or event name as people say it ("We Love Philly (AM)")
  staff text[] not null default '{}',           -- who is going, first names as used on the calendar
  arrive_early_min smallint check (arrive_early_min is null or arrive_early_min between 0 and 240),
  travel_to_min smallint check (travel_to_min is null or travel_to_min between 0 and 240),
  travel_from_min smallint check (travel_from_min is null or travel_from_min between 0 and 240),
  gcal_event_id text,
  reserved_by uuid references public.messages (id) on delete set null,   -- a queued or drafted offer is holding this window
  notes text,
  legacy_ref text,                              -- Slot Inventory row, kept only so an import can be re-run without duplicates
  needs_review boolean not null default false,
  review_reason text,
  created_by uuid references public.admin_users (id) on delete set null,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  constraint visit_slots_ends_after_start check (ends_at > starts_at),
  constraint visit_slots_named_when_taken check (status not in ('offered', 'hold', 'booked') or org_id is not null or nullif(btrim(label), '') is not null)
);

create unique index if not exists visit_slots_gcal on public.visit_slots (gcal_event_id) where gcal_event_id is not null;
create unique index if not exists visit_slots_legacy on public.visit_slots (legacy_ref) where legacy_ref is not null;
create index if not exists visit_slots_date on public.visit_slots (slot_date, starts_at) where status <> 'cancelled';
create index if not exists visit_slots_org on public.visit_slots (org_id) where org_id is not null;
create index if not exists visit_slots_review on public.visit_slots (slot_date) where needs_review;

drop trigger if exists visit_slots_updated_at on public.visit_slots;
create trigger visit_slots_updated_at before update on public.visit_slots
  for each row execute function public.set_updated_at();

-- the school's own people on a visit (Audrey and MiMi on the Strawberry Mansion visit)
create table if not exists public.visit_slot_guests (
  slot_id uuid not null references public.visit_slots (id) on delete cascade,
  contact_id uuid not null references public.org_contacts (id) on delete cascade,
  primary key (slot_id, contact_id)
);

-- Time each person is tied up: arrive early + travel there, the visit, travel back. Unknown travel counts as zero (and the app says "not set").
create or replace view public.visit_slot_blocks with (security_invoker = true) as
  select s.id as slot_id, s.slot_date, s.status, s.label, p.person,
         (s.slot_date + s.starts_at) - make_interval(mins => coalesce(s.arrive_early_min, 0) + coalesce(s.travel_to_min, 0)) as block_from,
         (s.slot_date + s.ends_at) + make_interval(mins => coalesce(s.travel_from_min, 0)) as block_to,
         (s.travel_to_min is null) as travel_unset
  from public.visit_slots s
  cross join lateral unnest(s.staff) as p(person)
  where s.status in ('offered', 'hold', 'booked');

-- Two slots that tie up the same person at the same time. One row per pair and person, lower id first.
create or replace view public.visit_slot_clashes with (security_invoker = true) as
  select a.slot_id as slot_a, b.slot_id as slot_b, a.person, a.slot_date,
         greatest(a.block_from, b.block_from) as overlap_from, least(a.block_to, b.block_to) as overlap_to
  from public.visit_slot_blocks a
  join public.visit_slot_blocks b
    on a.person = b.person and a.slot_date = b.slot_date and a.slot_id < b.slot_id
   and a.block_from < b.block_to and b.block_from < a.block_to;

-- A message that offers windows holds them while it is queued or drafted; sending it makes them Offered. Cancelling or failing releases them.
create or replace function public.slots_follow_message()
returns trigger
language plpgsql
as $$
begin
  if new.status = 'sent' and old.status is distinct from 'sent' then
    update public.visit_slots s
       set status = 'offered', org_id = coalesce(s.org_id, new.org_id), reserved_by = null
     where s.reserved_by = new.id and s.status = 'open';
  elsif new.status in ('cancelled', 'failed', 'skipped', 'blocked') and old.status is distinct from new.status then
    update public.visit_slots set reserved_by = null where reserved_by = new.id;
  end if;
  return new;
end $$;

drop trigger if exists messages_release_slots on public.messages;
create trigger messages_release_slots after update of status on public.messages
  for each row execute function public.slots_follow_message();

alter table public.visit_slots enable row level security;
alter table public.visit_slot_guests enable row level security;

drop policy if exists visit_slots_select on public.visit_slots;
create policy visit_slots_select on public.visit_slots for select using (public.is_admin());
drop policy if exists visit_slots_insert on public.visit_slots;
create policy visit_slots_insert on public.visit_slots for insert with check (public.is_admin());
drop policy if exists visit_slots_update on public.visit_slots;
create policy visit_slots_update on public.visit_slots for update using (public.is_admin()) with check (public.is_admin());
drop policy if exists visit_slots_delete on public.visit_slots;
create policy visit_slots_delete on public.visit_slots for delete using (public.is_super_admin());

drop policy if exists visit_slot_guests_select on public.visit_slot_guests;
create policy visit_slot_guests_select on public.visit_slot_guests for select using (public.is_admin());
drop policy if exists visit_slot_guests_insert on public.visit_slot_guests;
create policy visit_slot_guests_insert on public.visit_slot_guests for insert with check (public.is_admin());
drop policy if exists visit_slot_guests_delete on public.visit_slot_guests;
create policy visit_slot_guests_delete on public.visit_slot_guests for delete using (public.is_admin());

comment on table public.visit_slots is 'Outreach Hub: windows that exist (offered, hold, booked, blocked, or added on purpose). Open time is worked out from calendars, not stored as a grid. Replaces the Slot Inventory sheet.';
comment on view public.visit_slot_clashes is 'Pairs of slots that tie up the same person at the same time once arrive-early and travel are counted.';
