-- LiftOff applications (2026-12-03). Idempotent.
--
-- LiftOff is a separate program whose applications come in through a JotForm
-- that writes to a Google Sheet. The Sheet stays the source of the applicant's
-- answers (the app only READS it); everything staff add — pipeline status,
-- notes, archive — lives here, keyed on JotForm's Submission ID so a re-sorted
-- or re-exported Sheet never loses or duplicates anything.
--
-- Deliberately separate from the Foundations tables: no LiftOff row ever shows
-- up in Foundations lists, counts, reminders, or duplicate checks.

create table if not exists public.liftoff_applications (
  id uuid primary key default gen_random_uuid(),
  submission_id text not null unique,

  -- Copied from the Sheet on every sync (never edited by staff).
  submitted_at timestamptz,
  first_name text,
  last_name text,
  preferred_name text,
  email text,
  phone text,
  date_of_birth date,
  education text,
  city text,
  state text,
  zip text,
  answers jsonb not null default '{}'::jsonb, -- every column, keyed by Sheet header
  missing_from_sheet_at timestamptz,          -- row no longer in the Sheet (kept, flagged)
  synced_at timestamptz not null default now(),

  -- Staff-owned (sync never touches these).
  status text not null default 'applied'
    check (status in ('applied', 'reviewed', 'interview_scheduled', 'interviewed',
                      'offer', 'waitlisted', 'denied')),
  status_changed_at timestamptz,
  status_changed_by uuid references public.admin_users (id),
  archived_at timestamptz,
  archived_by uuid references public.admin_users (id),
  archive_reason text check (archive_reason in ('duplicate', 'withdrew', 'test_spam', 'other')),
  archive_note text,
  duplicate_of uuid references public.liftoff_applications (id),

  created_at timestamptz not null default now()
);
create index if not exists liftoff_applications_status_idx on public.liftoff_applications (status);

create table if not exists public.liftoff_notes (
  id uuid primary key default gen_random_uuid(),
  application_id uuid not null references public.liftoff_applications (id) on delete cascade,
  author_id uuid references public.admin_users (id),
  body text not null,
  created_at timestamptz not null default now()
);
create index if not exists liftoff_notes_application_idx on public.liftoff_notes (application_id);

-- Pairs staff confirmed are NOT the same person. Smaller id first.
create table if not exists public.liftoff_duplicate_dismissals (
  app_a uuid not null references public.liftoff_applications (id) on delete cascade,
  app_b uuid not null references public.liftoff_applications (id) on delete cascade,
  dismissed_by uuid references public.admin_users (id),
  dismissed_at timestamptz not null default now(),
  primary key (app_a, app_b),
  check (app_a < app_b)
);

-- Review rules (age range, local zip prefixes) and sync bookkeeping.
create table if not exists public.liftoff_settings (
  key text primary key,
  value jsonb not null,
  updated_at timestamptz not null default now(),
  updated_by uuid references public.admin_users (id)
);

-- Staff only, for every table. Students never see LiftOff data.
alter table public.liftoff_applications enable row level security;
alter table public.liftoff_notes enable row level security;
alter table public.liftoff_duplicate_dismissals enable row level security;
alter table public.liftoff_settings enable row level security;

drop policy if exists liftoff_applications_admin on public.liftoff_applications;
create policy liftoff_applications_admin on public.liftoff_applications
  for all using (public.is_admin()) with check (public.is_admin());
drop policy if exists liftoff_notes_admin on public.liftoff_notes;
create policy liftoff_notes_admin on public.liftoff_notes
  for all using (public.is_admin()) with check (public.is_admin());
drop policy if exists liftoff_duplicate_dismissals_admin on public.liftoff_duplicate_dismissals;
create policy liftoff_duplicate_dismissals_admin on public.liftoff_duplicate_dismissals
  for all using (public.is_admin()) with check (public.is_admin());
drop policy if exists liftoff_settings_admin on public.liftoff_settings;
create policy liftoff_settings_admin on public.liftoff_settings
  for all using (public.is_admin()) with check (public.is_admin());

grant select, insert, update, delete on public.liftoff_applications,
  public.liftoff_notes, public.liftoff_duplicate_dismissals, public.liftoff_settings
  to authenticated, service_role;
revoke all on public.liftoff_applications, public.liftoff_notes,
  public.liftoff_duplicate_dismissals, public.liftoff_settings from anon;
