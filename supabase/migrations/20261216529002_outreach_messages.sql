-- Outreach Hub, second migration: templates, the test gate, batches, messages, replies.
-- Draft for review. Do NOT run against the live project. Apply to the `outreach-hub` Supabase branch only, after 529001 and after Nick reviews.
--
-- This is the ONE log. Mail merge writes to it, and the org timeline, the inbox, and later the Students and Schedule
-- pages only read from it. Nothing else keeps its own email history.
--
-- Decisions it follows (hub plan section 0020 and 7.1, option B):
--   1. Apps Script is the mailer first. The portal never talks to Gmail. It writes `queued` messages; the script (running as
--      outreach@) claims them with claim_outbox(), makes Gmail DRAFTS, and reports back. Jay still reads and sends every draft.
--   2. Drafts only in this migration. There is no `sent` writer yet and no send path.
--   3. Org mail only. Student and parent mail is NOT stored here (hub plan DECISION 6, `people` is a separate, restricted decision).
--   4. All active admins read and write (is_admin()). Deletes need is_super_admin(). The app never hard deletes: use `cancelled`.
--   5. Safe to run more than once. Templates are NOT a second table: partner templates share email_templates (see below).
--      Email history is NOT a second silo either: the email_history view at the bottom reads all three logs together.
--   6. A message the bridge claimed but never reported on becomes `failed`, never `queued` again: a retry could make a second draft.

-- ---------------------------------------------------------------------------
-- templates (shared table, now email_templates) and the signature
-- ---------------------------------------------------------------------------

-- ONE global template table (email_templates) for all outbound email text (Jay, 2026-12-16: merge templates). Partner outreach templates live beside the
-- LiftOff applicant templates in email_templates, told apart by `audience`. The 11 existing rows keep working untouched:
-- they get audience 'applicants' and no key. A partner template needs a key (the Mail merge and the test gate refer to it).
-- Archived (archived_at set) replaces the old is_active flag: one way to switch a template off.
-- The table is renamed liftoff_email_templates -> email_templates (Jay, 2026-12-16: global email templates). Existing rows, the foreign key
-- from liftoff_emails.template_id, and the admin policy all follow the rename. Guarded so a second run does nothing.
do $$ begin
  if to_regclass('public.email_templates') is null and to_regclass('public.liftoff_email_templates') is not null then
    alter table public.liftoff_email_templates rename to email_templates;
  end if;
  if exists (select 1 from pg_policies where schemaname = 'public' and tablename = 'email_templates' and policyname = 'liftoff_email_templates_admin') then
    alter policy liftoff_email_templates_admin on public.email_templates rename to email_templates_admin;
  end if;
end $$;

alter table public.email_templates
  add column if not exists key text,
  add column if not exists audience text not null default 'applicants',
  add column if not exists attachments text[] not null default '{}',   -- Drive file ids, same as the Templates tab
  add column if not exists flags text[] not null default '{}',
  add column if not exists notes text,
  add column if not exists version integer not null default 1,
  add column if not exists last_reviewed_on date,
  add column if not exists created_by uuid references public.admin_users (id) on delete set null;

alter table public.email_templates drop constraint if exists email_templates_audience_check;
alter table public.email_templates add constraint email_templates_audience_check check (audience in ('applicants', 'partners'));
alter table public.email_templates drop constraint if exists email_templates_key_check;
alter table public.email_templates add constraint email_templates_key_check
  check (key is null or (key = lower(key) and key ~ '^[a-z0-9][a-z0-9-]*$'));
alter table public.email_templates drop constraint if exists email_templates_partner_needs_key;
alter table public.email_templates add constraint email_templates_partner_needs_key check (audience <> 'partners' or key is not null);
alter table public.email_templates drop constraint if exists email_templates_flags_check;
alter table public.email_templates add constraint email_templates_flags_check
  check (flags <@ array['ignore-next-step', 'skip-replied', 'pool:liftoff', 'plain']);
create unique index if not exists email_templates_key on public.email_templates (key);

-- Compatibility alias for the OLD name, so the LiftOff pages already running on main keep working in the gap between this migration
-- and the new code going live. It shows only applicant templates, with the old columns. Safe to drop once main uses email_templates.
create or replace view public.liftoff_email_templates with (security_invoker = true) as
  select id, name, subject, body, archived_at, created_at, updated_at, updated_by
    from public.email_templates
   where audience = 'applicants';
grant select, insert, update, delete on public.liftoff_email_templates to authenticated, service_role;
comment on view public.liftoff_email_templates is 'Old name for applicant email templates. Use email_templates. Drop this view once nothing reads it.';

-- one row: the signature that goes at {{Signature}}. html is what Gmail gets; text is the plain fallback.
create table if not exists public.signature (
  id smallint primary key default 1 check (id = 1),
  html text,
  text text not null,
  updated_by uuid references public.admin_users (id) on delete set null,
  updated_at timestamptz not null default now()
);

drop trigger if exists signature_updated_at on public.signature;
create trigger signature_updated_at before update on public.signature
  for each row execute function public.set_updated_at();

-- ---------------------------------------------------------------------------
-- template_tests: the 14-day test gate, keyed by the hash of everything a recipient can see
-- ---------------------------------------------------------------------------

create table if not exists public.template_tests (
  id uuid primary key default gen_random_uuid(),
  template_key text not null references public.email_templates (key) on delete cascade,
  content_hash text not null,
  tested_by uuid references public.admin_users (id) on delete set null,
  tested_at timestamptz not null default now(),
  approved boolean not null default false
);
create index if not exists template_tests_lookup on public.template_tests (template_key, content_hash, tested_at desc);

-- ---------------------------------------------------------------------------
-- message_batches and messages
-- ---------------------------------------------------------------------------

create table if not exists public.message_batches (
  id uuid primary key default gen_random_uuid(),
  kind text not null default 'drafts' check (kind in ('drafts', 'test')),
  template_key text not null references public.email_templates (key),
  content_hash text not null,                  -- the template text this batch was built from
  audience text not null default 'partners' check (audience in ('partners', 'interested', 'applied', 'liftoff')),
  origin text,                                 -- where Jay clicked Email: 'partners', 'org', 'schedule'. Mail merge links back from this.
  origin_org_id uuid references public.orgs (id) on delete set null,
  include_unverified boolean not null default false,
  status text not null default 'open' check (status in ('open', 'cancelled')),
  created_by uuid references public.admin_users (id) on delete set null,
  created_at timestamptz not null default now()
);
create index if not exists message_batches_created on public.message_batches (created_at desc);

create table if not exists public.messages (
  id uuid primary key default gen_random_uuid(),
  batch_id uuid not null references public.message_batches (id) on delete cascade,
  org_id uuid not null references public.orgs (id) on delete cascade,
  contact_id uuid references public.org_contacts (id) on delete set null,   -- the To contact
  template_key text not null references public.email_templates (key),
  channel text not null default 'email' check (channel in ('email')),
  status text not null default 'queued' check (status in (
    'queued',      -- planned, waiting for the bridge
    'claimed',     -- the bridge has it; do not hand it out again
    'drafted',     -- a Gmail draft exists, waiting for Jay to read and send
    'sent',        -- set by reply sync later; nothing writes it yet
    'failed',
    'cancelled',
    'skipped',     -- a merge rule said no (status, Verify, replied recently, ...). skip_reason says which
    'blocked')),   -- lint or an unfilled token stopped it. skip_reason says what
  skip_reason text,
  error text,
  to_addr text,
  cc_addrs text[] not null default '{}',
  bcc_addrs text[] not null default '{}',
  subject text,
  body_plain text,
  body_html text,
  attachments text[] not null default '{}',
  plain_only boolean not null default false,
  windows_offered jsonb not null default '[]'::jsonb,
  content_hash text,
  draft_id text,                               -- Gmail draft id from the bridge
  thread_id text,                              -- Gmail thread id from the bridge
  claimed_at timestamptz,
  drafted_at timestamptz,
  sent_at timestamptz,
  bounce text check (bounce in ('address not found', 'blocked', 'mailbox full', 'bounced')),
  bounce_detail text,
  created_by uuid references public.admin_users (id) on delete set null,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  -- the same organization twice in one batch is always a bug
  constraint messages_no_double_in_batch unique (batch_id, org_id),
  constraint messages_queued_has_content check (
    status not in ('queued', 'claimed', 'drafted', 'sent') or (to_addr is not null and subject is not null and body_plain is not null))
);
create index if not exists messages_org_time on public.messages (org_id, created_at desc);
create index if not exists messages_status on public.messages (status) where status in ('queued', 'claimed');
create index if not exists messages_dedupe on public.messages (org_id, template_key, created_at desc) where status in ('queued', 'claimed', 'drafted', 'sent');
create unique index if not exists messages_thread on public.messages (thread_id) where thread_id is not null;

drop trigger if exists messages_updated_at on public.messages;
create trigger messages_updated_at before update on public.messages
  for each row execute function public.set_updated_at();

-- per-batch counts for the Mail merge and timeline screens. A view, so the numbers can never drift from the messages.
create or replace view public.message_batch_summary with (security_invoker = true) as
  select b.id as batch_id, b.template_key, b.kind, b.status as batch_status, b.created_at,
         count(m.id) as total,
         count(*) filter (where m.status = 'queued') as queued,
         count(*) filter (where m.status = 'claimed') as claimed,
         count(*) filter (where m.status = 'drafted') as drafted,
         count(*) filter (where m.status = 'sent') as sent,
         count(*) filter (where m.status = 'failed') as failed,
         count(*) filter (where m.status in ('skipped', 'blocked')) as held_back
  from public.message_batches b
  left join public.messages m on m.batch_id = b.id
  group by b.id;

-- ---------------------------------------------------------------------------
-- replies: what came back (reply, auto-reply, bounce). Reply sync writes these; no message text is stored, only a short snippet.
-- ---------------------------------------------------------------------------

create table if not exists public.replies (
  id uuid primary key default gen_random_uuid(),
  message_id uuid references public.messages (id) on delete set null,
  org_id uuid references public.orgs (id) on delete set null,
  gmail_message_id text not null unique,
  gmail_thread_id text,
  from_addr text,
  received_at timestamptz not null,
  kind text not null check (kind in ('reply', 'auto-reply', 'bounce')),
  bounce text check (bounce in ('address not found', 'blocked', 'mailbox full', 'bounced')),
  snippet text check (snippet is null or char_length(snippet) <= 300),
  handled boolean not null default false,
  handled_by uuid references public.admin_users (id) on delete set null,
  created_at timestamptz not null default now()
);
create index if not exists replies_org_time on public.replies (org_id, received_at desc);
create index if not exists replies_open on public.replies (received_at desc) where not handled;

-- the timeline row for a send points at its message, so the two never get out of step
alter table public.contact_log add column if not exists message_id uuid references public.messages (id) on delete set null;
create unique index if not exists contact_log_message on public.contact_log (message_id) where message_id is not null;

-- ---------------------------------------------------------------------------
-- The bridge's two writes. Service role only (the API routes use it); signed-in staff cannot call them.
-- ---------------------------------------------------------------------------

-- Hand out up to `take` queued messages, oldest first, each to exactly one caller (skip locked).
-- Anything claimed more than 20 minutes ago with no report becomes failed first: never re-queued, a retry could double-draft.
create or replace function public.claim_outbox(take integer default 40)
returns setof public.messages
language plpgsql
security definer
set search_path = public
as $$
begin
  update public.messages
     set status = 'failed', error = 'The mailer picked this up but never reported back. Check Gmail Drafts before queueing it again.'
   where status = 'claimed' and claimed_at < now() - interval '20 minutes';

  return query
    update public.messages m
       set status = 'claimed', claimed_at = now()
     where m.id in (
       select q.id from public.messages q
        join public.message_batches b on b.id = q.batch_id
        where q.status = 'queued' and b.status = 'open'
        order by q.created_at
        limit greatest(1, least(coalesce(take, 40), 40))
        for update of q skip locked)
    returning m.*;
end $$;

-- Record one outcome. Only a claimed message can become drafted or failed; a second report changes nothing.
create or replace function public.record_draft_result(p_message uuid, p_ok boolean, p_draft_id text, p_thread_id text, p_error text)
returns boolean
language plpgsql
security definer
set search_path = public
as $$
declare n integer;
begin
  update public.messages
     set status = case when p_ok then 'drafted' else 'failed' end,
         draft_id = case when p_ok then p_draft_id end,
         thread_id = case when p_ok then p_thread_id end,
         drafted_at = case when p_ok then now() end,
         error = case when p_ok then null else left(coalesce(p_error, 'The mailer reported a failure.'), 500) end
   where id = p_message and status = 'claimed';
  get diagnostics n = row_count;
  return n = 1;
end $$;

revoke all on function public.claim_outbox(integer) from public, anon, authenticated;
revoke all on function public.record_draft_result(uuid, boolean, text, text, text) from public, anon, authenticated;
grant execute on function public.claim_outbox(integer) to service_role;
grant execute on function public.record_draft_result(uuid, boolean, text, text, text) to service_role;

-- ---------------------------------------------------------------------------
-- Row level security: active admins only
-- ---------------------------------------------------------------------------

alter table public.signature enable row level security;
alter table public.template_tests enable row level security;
alter table public.message_batches enable row level security;
alter table public.messages enable row level security;
alter table public.replies enable row level security;


drop policy if exists signature_select on public.signature;
create policy signature_select on public.signature for select using (public.is_admin());
drop policy if exists signature_insert on public.signature;
create policy signature_insert on public.signature for insert with check (public.is_admin());
drop policy if exists signature_update on public.signature;
create policy signature_update on public.signature for update using (public.is_admin()) with check (public.is_admin());

drop policy if exists template_tests_select on public.template_tests;
create policy template_tests_select on public.template_tests for select using (public.is_admin());
drop policy if exists template_tests_insert on public.template_tests;
create policy template_tests_insert on public.template_tests for insert with check (public.is_admin());
drop policy if exists template_tests_delete on public.template_tests;
create policy template_tests_delete on public.template_tests for delete using (public.is_super_admin());

drop policy if exists message_batches_select on public.message_batches;
create policy message_batches_select on public.message_batches for select using (public.is_admin());
drop policy if exists message_batches_insert on public.message_batches;
create policy message_batches_insert on public.message_batches for insert with check (public.is_admin());
drop policy if exists message_batches_update on public.message_batches;
create policy message_batches_update on public.message_batches for update using (public.is_admin()) with check (public.is_admin());
drop policy if exists message_batches_delete on public.message_batches;
create policy message_batches_delete on public.message_batches for delete using (public.is_super_admin());

drop policy if exists messages_select on public.messages;
create policy messages_select on public.messages for select using (public.is_admin());
drop policy if exists messages_insert on public.messages;
create policy messages_insert on public.messages for insert with check (public.is_admin());
drop policy if exists messages_update on public.messages;
create policy messages_update on public.messages for update using (public.is_admin()) with check (public.is_admin());
drop policy if exists messages_delete on public.messages;
create policy messages_delete on public.messages for delete using (public.is_super_admin());

drop policy if exists replies_select on public.replies;
create policy replies_select on public.replies for select using (public.is_admin());
drop policy if exists replies_update on public.replies;
create policy replies_update on public.replies for update using (public.is_admin()) with check (public.is_admin());
drop policy if exists replies_delete on public.replies;
create policy replies_delete on public.replies for delete using (public.is_super_admin());
-- no insert policy for staff: reply sync writes replies with the service role

comment on table public.messages is 'Outreach Hub: the one log of every outreach email (org mail only). Org timeline, inbox, and Mail merge read this; nothing keeps a second history.';
comment on table public.message_batches is 'Outreach Hub: one Mail merge run. origin says where the Email button was clicked so Mail merge can link back.';
comment on function public.claim_outbox(integer) is 'Service role only. The Apps Script bridge claims queued messages here, each to one caller.';

-- ---------------------------------------------------------------------------
-- email_history: ONE place to read every email the portal and the hub have made (Jay, 2026-12-16: merge email history).
-- The three logs keep their own writers (each has different fields and its own send path), but nothing else keeps a history:
-- this view reads them together. No bodies here (privacy); open the source row for the text. Security invoker: whoever reads it
-- sees only what their own access already allows on each log.
-- ---------------------------------------------------------------------------

create or replace view public.email_history with (security_invoker = true) as
  select 'applicant'::text as audience, 'liftoff_emails'::text as source, e.id::text as source_id, e.recipient, e.subject, e.status,
         e.sent_at as at, e.sent_by as by_admin, e.application_id as subject_id, 'email'::text as channel
    from public.liftoff_emails e
  union all
  select 'partner', 'messages', m.id::text, m.to_addr, m.subject, m.status,
         coalesce(m.sent_at, m.drafted_at, m.created_at), m.created_by, m.org_id, m.channel
    from public.messages m
  union all
  select 'student', 'notification_log', n.id::text, n.recipient, n.template, n.status,
         n.sent_at, null::uuid, n.application_id, n.channel
    from public.notification_log n;

comment on view public.email_history is 'Outreach Hub: every email in one list (applicants, partner orgs, students and parents). Reads liftoff_emails, messages and notification_log; each still has its own writer.';
