import "server-only";
import { cookies } from "next/headers";
import { createClient } from "@/utils/supabase/server";
import { logAdminAction, type AdminUser } from "@/utils/admin";

// Edit / remove a staff note (Foundations admin_notes or LiftOff
// liftoff_notes). Only the note's author or a super admin may. Removal is
// soft (deleted_at), and the text before each change goes to the audit log.

type Table = "admin_notes" | "liftoff_notes";
const ENTITY: Record<Table, string> = { admin_notes: "application", liftoff_notes: "liftoff_application" };
const NOT_ALLOWED = "Only the person who wrote this note (or a super admin) can change it.";
const MISSING = "That note wasn't found — it may have been removed. Refresh the page.";
const NOT_READY = "Editing notes needs a database update first (the note edits migration).";

async function loadNote(table: Table, noteId: string) {
  if (!/^[0-9a-f-]{36}$/i.test(noteId)) return { note: null, error: MISSING };
  const supabase = createClient(await cookies());
  const { data, error } = await supabase
    .from(table)
    .select("id, application_id, author_id, body, deleted_at")
    .eq("id", noteId)
    .maybeSingle();
  if (error) return { note: null, error: error.code === "42703" ? NOT_READY : error.message };
  if (!data || data.deleted_at) return { note: null, error: MISSING };
  return {
    note: data as { id: string; application_id: string; author_id: string | null; body: string },
    error: null,
  };
}

export async function editNote(
  table: Table,
  admin: AdminUser,
  noteId: string,
  body: string,
): Promise<{ error?: string; applicationId?: string }> {
  if (!body.trim()) return { error: "A note can't be empty — use Remove instead." };
  const { note, error } = await loadNote(table, noteId);
  if (!note) return { error: error ?? MISSING };
  if (note.author_id !== admin.id && !admin.isSuperAdmin) return { error: NOT_ALLOWED };
  if (note.body === body.trim()) return { applicationId: note.application_id };

  const supabase = createClient(await cookies());
  const { error: upErr } = await supabase
    .from(table)
    .update({ body: body.trim(), edited_at: new Date().toISOString(), edited_by: admin.id })
    .eq("id", noteId);
  if (upErr) return { error: upErr.code === "42703" ? NOT_READY : `Couldn't save the note: ${upErr.message}` };
  await logAdminAction({
    actor: admin,
    action: "note.edit",
    entityType: ENTITY[table],
    entityId: note.application_id,
    before: { note_id: noteId, body: note.body },
    after: { note_id: noteId, body: body.trim() },
  });
  return { applicationId: note.application_id };
}

export async function removeNote(
  table: Table,
  admin: AdminUser,
  noteId: string,
): Promise<{ error?: string; applicationId?: string }> {
  const { note, error } = await loadNote(table, noteId);
  if (!note) return { error: error ?? MISSING };
  if (note.author_id !== admin.id && !admin.isSuperAdmin) return { error: NOT_ALLOWED };

  const supabase = createClient(await cookies());
  const { error: upErr } = await supabase
    .from(table)
    .update({ deleted_at: new Date().toISOString(), deleted_by: admin.id })
    .eq("id", noteId);
  if (upErr) return { error: upErr.code === "42703" ? NOT_READY : `Couldn't remove the note: ${upErr.message}` };
  await logAdminAction({
    actor: admin,
    action: "note.remove",
    entityType: ENTITY[table],
    entityId: note.application_id,
    before: { note_id: noteId, body: note.body },
  });
  return { applicationId: note.application_id };
}

export type LoadedNote = {
  id: string;
  body: string;
  author: string;
  authorEmail: string;
  createdAt: string;
  editedAt: string | null;
  canEdit: boolean;
};

/**
 * Notes for one application, newest first, removed ones left out. Falls back
 * to the original columns if the note-edits migration hasn't run yet.
 */
export async function loadNotes(table: Table, applicationId: string): Promise<LoadedNote[]> {
  const { getAdminUser } = await import("@/utils/admin");
  const [admin, supabase] = [await getAdminUser(), createClient(await cookies())];
  const fk = `admin_users!${table}_author_id_fkey(email, first_name, last_name)`;
  type Row = {
    id: string;
    body: string;
    created_at: string;
    author_id: string | null;
    edited_at?: string | null;
    deleted_at?: string | null;
    admin_users: { email: string; first_name: string | null; last_name: string | null } | null;
  };
  let res = await supabase
    .from(table)
    .select(`id, body, created_at, author_id, edited_at, deleted_at, ${fk}`)
    .eq("application_id", applicationId)
    .order("created_at", { ascending: false });
  if (res.error?.code === "42703") {
    res = await supabase
      .from(table)
      .select(`id, body, created_at, author_id, ${fk}`)
      .eq("application_id", applicationId)
      .order("created_at", { ascending: false });
  }
  return ((res.data ?? []) as unknown as Row[])
    .filter((n) => !n.deleted_at)
    .map((n) => ({
      id: n.id,
      body: n.body,
      author:
        [n.admin_users?.first_name, n.admin_users?.last_name].filter(Boolean).join(" ") ||
        n.admin_users?.email ||
        "Launchpad staff",
      authorEmail: n.admin_users?.email ?? "Launchpad staff",
      createdAt: n.created_at,
      editedAt: n.edited_at ?? null,
      canEdit: Boolean(admin && (n.author_id === admin.id || admin.isSuperAdmin)),
    }));
}
