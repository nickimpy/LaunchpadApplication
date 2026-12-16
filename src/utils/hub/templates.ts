import "server-only";
import { cookies } from "next/headers";
import { createClient } from "@/utils/supabase/server";

// Outreach Hub: reads for the Templates page and the Mail merge composer (migration 529002). RLS (is_admin).
// Partner templates live in liftoff_email_templates (audience 'partners'), the same table as the LiftOff applicant templates.
// "Active" is archived_at being empty: one way to switch a template off.

export type TemplateRow = {
  key: string; name: string; audience: string; subject: string; body: string; attachments: string[]; flags: string[];
  notes: string | null; version: number; is_active: boolean; updated_at: string;
};

const COLUMNS = "key, name, audience, subject, body, attachments, flags, notes, version, archived_at, updated_at";

type Raw = Omit<TemplateRow, "is_active"> & { archived_at: string | null };
const toRow = ({ archived_at, ...t }: Raw): TemplateRow => ({ ...t, is_active: !archived_at });

export async function getTemplates(opts: { activeOnly?: boolean } = {}): Promise<{ rows: TemplateRow[]; error: string | null }> {
  const supabase = createClient(await cookies());
  let q = supabase.from("liftoff_email_templates").select(COLUMNS).eq("audience", "partners").order("name");
  if (opts.activeOnly) q = q.is("archived_at", null);
  const { data, error } = await q;
  return { rows: ((data ?? []) as unknown as Raw[]).map(toRow), error: error ? error.message : null };
}

export async function getTemplate(key: string): Promise<TemplateRow | null> {
  if (!/^[a-z0-9][a-z0-9-]*$/.test(key)) return null;
  const supabase = createClient(await cookies());
  const { data } = await supabase.from("liftoff_email_templates").select(COLUMNS).eq("audience", "partners").eq("key", key).maybeSingle();
  return data ? toRow(data as unknown as Raw) : null;
}

export async function getSignature(): Promise<{ text: string; html: string | null } | null> {
  const supabase = createClient(await cookies());
  const { data } = await supabase.from("signature").select("text, html").eq("id", 1).maybeSingle();
  return data ?? null;
}
