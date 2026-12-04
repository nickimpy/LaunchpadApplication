-- LiftOff emails (2026-12-04). Idempotent.
--
-- Staff email LiftOff applicants from the dashboard: one person from their
-- profile, or a group picked on the list. Templates are staff-editable starting
-- points (never deleted — archived). Every send attempt is kept in
-- liftoff_emails, which is the history shown on each profile.
--
-- Mail goes out through the portal's existing sender (portal@, Reply-To apply@).

create table if not exists public.liftoff_email_templates (
  id uuid primary key default gen_random_uuid(),
  name text not null,
  subject text not null,
  body text not null,          -- plain text; {{first_name}} etc. filled in per person
  archived_at timestamptz,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  updated_by uuid references public.admin_users (id)
);

create table if not exists public.liftoff_emails (
  id uuid primary key default gen_random_uuid(),
  application_id uuid not null references public.liftoff_applications (id) on delete cascade,
  template_id uuid references public.liftoff_email_templates (id) on delete set null,
  batch_id uuid,               -- same id for everyone in one group send
  recipient text not null,
  subject text not null,       -- exactly what was sent, after merge fields
  body text not null,
  status text not null check (status in ('sent', 'failed', 'dry_run', 'capped')),
  error text,
  sent_by uuid references public.admin_users (id),
  sent_at timestamptz not null default now()
);
create index if not exists liftoff_emails_application_idx on public.liftoff_emails (application_id, sent_at);
create index if not exists liftoff_emails_recipient_idx on public.liftoff_emails (recipient, sent_at);

alter table public.liftoff_email_templates enable row level security;
alter table public.liftoff_emails enable row level security;

drop policy if exists liftoff_email_templates_admin on public.liftoff_email_templates;
create policy liftoff_email_templates_admin on public.liftoff_email_templates
  for all using (public.is_admin()) with check (public.is_admin());
drop policy if exists liftoff_emails_admin on public.liftoff_emails;
create policy liftoff_emails_admin on public.liftoff_emails
  for all using (public.is_admin()) with check (public.is_admin());

grant select, insert, update, delete on public.liftoff_email_templates, public.liftoff_emails
  to authenticated, service_role;
revoke all on public.liftoff_email_templates, public.liftoff_emails from anon;

-- Starter templates, only on first run. [Bracketed] parts must be filled in
-- before the app will send.
insert into public.liftoff_email_templates (name, subject, body)
select * from (values
  ('Interview invitation',
   'LiftOff: let''s schedule your interview',
   E'Hi {{first_name}},\n\nThanks for applying to LiftOff! We''d like to invite you to an interview.\n\n[Add interview times or a booking link]\n\nJust reply to this email to confirm a time, or let us know if none of these work.\n\nThe LiftOff team at Launchpad Philly'),
  ('Missing documents',
   'LiftOff: one more thing for your application',
   E'Hi {{first_name}},\n\nThanks for applying to LiftOff! We''re missing [your resume / your unofficial transcript] from your application.\n\nYou can reply to this email with it attached.\n\nThe LiftOff team at Launchpad Philly'),
  ('Offer',
   'Welcome to LiftOff!',
   E'Hi {{first_name}},\n\nCongratulations — we''re excited to offer you a spot in LiftOff!\n\n[Add next steps, start date and the date to reply by]\n\nThe LiftOff team at Launchpad Philly'),
  ('Waitlist',
   'Your LiftOff application',
   E'Hi {{first_name}},\n\nThank you for applying to LiftOff. We had more strong applicants than spots, and we''ve placed you on our waitlist.\n\n[Add when they''ll hear back]\n\nThe LiftOff team at Launchpad Philly'),
  ('Not moving forward',
   'Your LiftOff application',
   E'Hi {{first_name}},\n\nThank you for applying to LiftOff and for the time you put into your application. We aren''t able to offer you a spot this cycle.\n\n[Optional: other Launchpad programs or resources]\n\nWe wish you the very best.\n\nThe LiftOff team at Launchpad Philly')
) as t (name, subject, body)
where not exists (select 1 from public.liftoff_email_templates);
