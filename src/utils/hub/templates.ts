import "server-only";
import { cookies } from "next/headers";
import { createClient } from "@/utils/supabase/server";

// Outreach Hub: reads for the Templates page and the Mail merge composer (migration 529002). RLS (is_admin).

export type TemplateRow = {
  key: string; name: string; audience: string; subject: string; body: string; attachments: string[]; flags: string[];
  notes: string | null; version: number; is_active: boolean; updated_at: string;
};

const COLUMNS = "key, name, audience, subject, body, attachments, flags, notes, version, is_active, updated_at";

export async function getTemplates(opts: { activeOnly?: boolean } = {}): Promise<{ rows: TemplateRow[]; error: string | null }> {
  const supabase = createClient(await cookies());
  let q = supabase.from("templates").select(COLUMNS).order("name");
  if (opts.activeOnly) q = q.eq("is_active", true);
  const { data, error } = await q;
  return { rows: (data ?? []) as TemplateRow[], error: error ? error.message : null };
}

export async function getTemplate(key: string): Promise<TemplateRow | null> {
  if (!/^[a-z0-9][a-z0-9-]*$/.test(key)) return null;
  const supabase = createClient(await cookies());
  const { data } = await supabase.from("templates").select(COLUMNS).eq("key", key).maybeSingle();
  return (data as TemplateRow) ?? null;
}

export async function getSignature(): Promise<{ text: string; html: string | null } | null> {
  const supabase = createClient(await cookies());
  const { data } = await supabase.from("signature").select("text, html").eq("id", 1).maybeSingle();
  return data ?? null;
}
