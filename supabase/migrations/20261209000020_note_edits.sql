-- Editable, removable staff notes (2026-12-09). Idempotent.
--
-- Foundations (admin_notes) and LiftOff (liftoff_notes) notes can be edited
-- and removed by their author or a super admin. Removal is SOFT: the row stays,
-- hidden from the profile, and the audit log keeps the text before every edit
-- and removal — nothing staff wrote is ever lost.

alter table public.admin_notes
  add column if not exists edited_at timestamptz,
  add column if not exists edited_by uuid references public.admin_users (id),
  add column if not exists deleted_at timestamptz,
  add column if not exists deleted_by uuid references public.admin_users (id);

alter table public.liftoff_notes
  add column if not exists edited_at timestamptz,
  add column if not exists edited_by uuid references public.admin_users (id),
  add column if not exists deleted_at timestamptz,
  add column if not exists deleted_by uuid references public.admin_users (id);
