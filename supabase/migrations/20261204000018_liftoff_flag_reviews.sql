-- LiftOff flag reviews (2026-12-04). Idempotent.
--
-- Review flags (age, advanced degree, location) are worked out from the
-- applicant's answers. When staff have talked to the applicant and have a plan,
-- they mark that flag resolved with a note. Never deleted: reopening sets
-- reopened_at, so the history of who cleared what, and why, is kept.

create table if not exists public.liftoff_flag_reviews (
  id uuid primary key default gen_random_uuid(),
  application_id uuid not null references public.liftoff_applications (id) on delete cascade,
  kind text not null check (kind in ('age', 'advanced_degree', 'location')),
  note text not null,
  resolved_by uuid references public.admin_users (id),
  resolved_at timestamptz not null default now(),
  reopened_by uuid references public.admin_users (id),
  reopened_at timestamptz
);
-- At most one live resolution per flag.
create unique index if not exists liftoff_flag_reviews_live_idx
  on public.liftoff_flag_reviews (application_id, kind) where reopened_at is null;

alter table public.liftoff_flag_reviews enable row level security;
drop policy if exists liftoff_flag_reviews_admin on public.liftoff_flag_reviews;
create policy liftoff_flag_reviews_admin on public.liftoff_flag_reviews
  for all using (public.is_admin()) with check (public.is_admin());
grant select, insert, update, delete on public.liftoff_flag_reviews to authenticated, service_role;
revoke all on public.liftoff_flag_reviews from anon;
