-- Outreach Hub, first migration: partners (orgs), contacts, and the contact log.
-- Draft for review. Do NOT run against the live project. Apply to the `outreach-hub` Supabase branch only, after Nick reviews.
--
-- Decisions it follows (hub plan 15.1, Jay 2026-11-19):
--   1. All active admins use the hub: RLS is is_admin() (deletes need is_super_admin()). No new role.
--   2. `orgs` owns partner status. schools.is_partner is DERIVED from it (Jay, pre-approved 2026-12-16): the trigger below keeps it in
--      step for every school that has a linked org, so the Applicants pages that read schools.is_partner keep working with one source of truth.
--      A school with no linked org is left exactly as it is. Partner = a linked, active org whose status is Signed or Active partner.
--   3. No applicant PII here. Counts per org come later from `applications` by school id.
--   4. Never hard delete in the app: is_active and archived_at.
--   5. The old sheets are NOT imported (Jay, 2026-12-16): the team enters partners by hand. The legacy_* columns and needs_review stay
--      available for notes and staff flags; nothing fills them automatically.
--   6. Safe to run more than once (every statement is if-not-exists / or-replace / drop-then-create), like the other portal migrations.

-- ---------------------------------------------------------------------------
-- orgs
-- ---------------------------------------------------------------------------

create table if not exists public.orgs (
  id uuid primary key default gen_random_uuid(),
  name text not null,
  -- lower-case, letters and digits only; used to stop two rows for one organization and to match aliases
  name_key text not null,
  network text not null default 'Other' check (network in (
    'School District of Philadelphia', 'Mastery Schools', 'Charter', 'Catholic / Private',
    'Community org', 'Workforce nonprofit', 'College / university', 'Employer / job board', 'Other')),
  school_id uuid references public.schools (id) on delete set null,
  -- partner lifecycle (hub plan DECISION 3: the 15-value list). Imported sheet values are mapped; the original stays in legacy_status.
  status text not null default 'Prospect' check (status in (
    'Prospect', 'Outreach 1', 'Outreach 2', 'Outreach 3', 'Meeting scheduled', 'First meeting done',
    'Second meeting done', 'Verbal yes', 'Reviewing agreement', 'Signed', 'Active partner',
    'On hold', 'Not responsive', 'Declined', 'Not a good fit')),
  status_reason text,                       -- required in practice for On hold, Declined, Not a good fit
  legacy_status text,                       -- the sheet's own word: partners, potential partner, not a good fit, no contact
  -- which program this org is a recruitment partner for. Separate from status on purpose: two different relationships.
  pipeline text not null default 'Foundations' check (pipeline in ('Foundations', 'LiftOff', 'Both')),
  liftoff_stage text check (liftoff_stage in ('Not started', 'Contacted', 'Meeting set', 'Referring', 'Hosting')),
  owner_id uuid references public.admin_users (id) on delete set null,
  notes text,
  snooze_until date,
  -- free text kept exactly as typed in the old sheet; reviewed by a person, never parsed by the importer
  legacy_next_step text,
  legacy_verify text,
  legacy_more_contacts text,
  needs_review boolean not null default false,   -- importer flags rows it was not sure about
  review_reason text,
  is_active boolean not null default true,
  archived_at timestamptz,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  constraint orgs_archived_matches_active check ((is_active and archived_at is null) or (not is_active and archived_at is not null))
);

-- two active rows can never carry the same organization name
create unique index if not exists orgs_name_key_active on public.orgs (name_key) where is_active;
create index if not exists orgs_status on public.orgs (status) where is_active;
create index if not exists orgs_pipeline on public.orgs (pipeline) where is_active;
create index if not exists orgs_school on public.orgs (school_id) where school_id is not null;

drop trigger if exists orgs_updated_at on public.orgs;
create trigger orgs_updated_at before update on public.orgs
  for each row execute function public.set_updated_at();

-- other spellings of the same organization ("Frankford HS", "Frankford High School")
create table if not exists public.org_aliases (
  id uuid primary key default gen_random_uuid(),
  org_id uuid not null references public.orgs (id) on delete cascade,
  alias text not null,
  alias_key text not null unique,
  created_at timestamptz not null default now()
);
create index if not exists org_aliases_org on public.org_aliases (org_id);

-- ---------------------------------------------------------------------------
-- org_contacts: replaces the five contact slots and the packed "More Contacts" text
-- ---------------------------------------------------------------------------

create table if not exists public.org_contacts (
  id uuid primary key default gen_random_uuid(),
  org_id uuid not null references public.orgs (id) on delete cascade,
  name text,
  greeting text,                              -- what the email says: "Dana", "Mr. Daniels"
  role text,                                  -- "Counselor", "Principal", "General inbox"
  email text check (email is null or email = lower(email)),
  phone text,
  is_champion boolean not null default false,
  position smallint not null default 0,       -- 0 first; the first non-staff contact is the To address
  verify_flag text,                           -- why the sheet said to check this contact before emailing
  source text not null default 'import' check (source in ('import', 'public website', 'internal', 'referral', 'typed')),
  confidence text not null default 'not found' check (confidence in ('public website', 'internal', 'inferred from email format', 'not found')),
  last_verified_on date,
  do_not_contact boolean not null default false,
  bounced_at timestamptz,                     -- set by the inbox when a send to this address hard bounces; blocks further mail
  is_active boolean not null default true,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

-- one row per address per org, active or not: a contact who left is deactivated, not added again
create unique index if not exists org_contacts_email_per_org on public.org_contacts (org_id, email) where email is not null;
create index if not exists org_contacts_org on public.org_contacts (org_id) where is_active;
create index if not exists org_contacts_email on public.org_contacts (email) where email is not null;

drop trigger if exists org_contacts_updated_at on public.org_contacts;
create trigger org_contacts_updated_at before update on public.org_contacts
  for each row execute function public.set_updated_at();

-- ---------------------------------------------------------------------------
-- contact_log: every touch, in one timeline. Replaces Last Contacted, Next Step prose and cell comments.
-- ---------------------------------------------------------------------------

create table if not exists public.contact_log (
  id uuid primary key default gen_random_uuid(),
  org_id uuid not null references public.orgs (id) on delete cascade,
  contact_id uuid references public.org_contacts (id) on delete set null,
  occurred_at timestamptz not null,
  channel text not null check (channel in ('email', 'call', 'text', 'in person', 'linkedin', 'form', 'other')),
  direction text not null check (direction in ('out', 'in', 'internal')),
  owner_id uuid references public.admin_users (id) on delete set null,
  summary text,
  next_step_text text,
  next_step_due date,
  template_key text,
  gmail_thread_id text,
  imported boolean not null default false,    -- true for rows made from the old sheet
  created_by uuid references public.admin_users (id) on delete set null,
  created_at timestamptz not null default now()
);

create index if not exists contact_log_org_time on public.contact_log (org_id, occurred_at desc);
create index if not exists contact_log_due on public.contact_log (next_step_due) where next_step_due is not null;
create unique index if not exists contact_log_thread on public.contact_log (gmail_thread_id) where gmail_thread_id is not null;

-- last real touch per org (emails and calls in either direction; internal notes do not count). Forward-only by construction.
create or replace view public.org_last_touch with (security_invoker = true) as
  select org_id, max(occurred_at) as last_touch_at
  from public.contact_log
  where direction in ('out', 'in')
  group by org_id;

-- ---------------------------------------------------------------------------
-- schools.is_partner follows orgs.status (one source of truth for "partner school")
-- ---------------------------------------------------------------------------

create or replace function public.org_is_partner(p_school uuid)
returns boolean
language sql
stable
security definer
set search_path = public
as $$
  select exists (
    select 1 from public.orgs o
     where o.school_id = p_school and o.is_active and o.status in ('Signed', 'Active partner'))
$$;

-- Runs as the function owner so any active admin editing an org can update the school flag, even though staff have no direct write to schools here.
create or replace function public.orgs_sync_school_partner()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
begin
  if tg_op = 'UPDATE' and old.school_id is not null and old.school_id is distinct from new.school_id then
    update public.schools set is_partner = public.org_is_partner(old.school_id) where id = old.school_id;
  end if;
  if new.school_id is not null then
    update public.schools set is_partner = public.org_is_partner(new.school_id) where id = new.school_id;
  end if;
  return new;
end $$;

revoke all on function public.org_is_partner(uuid) from public, anon, authenticated;
revoke all on function public.orgs_sync_school_partner() from public, anon, authenticated;

drop trigger if exists orgs_sync_school_partner on public.orgs;
create trigger orgs_sync_school_partner after insert or update of status, school_id, is_active on public.orgs
  for each row execute function public.orgs_sync_school_partner();

-- ---------------------------------------------------------------------------
-- Row level security: active admins only
-- ---------------------------------------------------------------------------

alter table public.orgs enable row level security;
alter table public.org_aliases enable row level security;
alter table public.org_contacts enable row level security;
alter table public.contact_log enable row level security;

drop policy if exists orgs_select on public.orgs;
create policy orgs_select on public.orgs for select using (public.is_admin());
drop policy if exists orgs_insert on public.orgs;
create policy orgs_insert on public.orgs for insert with check (public.is_admin());
drop policy if exists orgs_update on public.orgs;
create policy orgs_update on public.orgs for update using (public.is_admin()) with check (public.is_admin());
drop policy if exists orgs_delete on public.orgs;
create policy orgs_delete on public.orgs for delete using (public.is_super_admin());

drop policy if exists org_aliases_select on public.org_aliases;
create policy org_aliases_select on public.org_aliases for select using (public.is_admin());
drop policy if exists org_aliases_insert on public.org_aliases;
create policy org_aliases_insert on public.org_aliases for insert with check (public.is_admin());
drop policy if exists org_aliases_update on public.org_aliases;
create policy org_aliases_update on public.org_aliases for update using (public.is_admin()) with check (public.is_admin());
drop policy if exists org_aliases_delete on public.org_aliases;
create policy org_aliases_delete on public.org_aliases for delete using (public.is_admin());

drop policy if exists org_contacts_select on public.org_contacts;
create policy org_contacts_select on public.org_contacts for select using (public.is_admin());
drop policy if exists org_contacts_insert on public.org_contacts;
create policy org_contacts_insert on public.org_contacts for insert with check (public.is_admin());
drop policy if exists org_contacts_update on public.org_contacts;
create policy org_contacts_update on public.org_contacts for update using (public.is_admin()) with check (public.is_admin());
drop policy if exists org_contacts_delete on public.org_contacts;
create policy org_contacts_delete on public.org_contacts for delete using (public.is_super_admin());

drop policy if exists contact_log_select on public.contact_log;
create policy contact_log_select on public.contact_log for select using (public.is_admin());
drop policy if exists contact_log_insert on public.contact_log;
create policy contact_log_insert on public.contact_log for insert with check (public.is_admin());
drop policy if exists contact_log_update on public.contact_log;
create policy contact_log_update on public.contact_log for update using (public.is_admin()) with check (public.is_admin());
drop policy if exists contact_log_delete on public.contact_log;
create policy contact_log_delete on public.contact_log for delete using (public.is_super_admin());

comment on table public.orgs is 'Outreach Hub: one row per organization. Partner status lives here and nowhere else.';
comment on table public.org_contacts is 'Outreach Hub: contacts at an organization. Staff-only (is_admin). Never exported without a lead''s action.';
comment on table public.contact_log is 'Outreach Hub: every touch with an organization, in one timeline.';
