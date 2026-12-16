"use server";

import { cookies } from "next/headers";
import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { createClient } from "@/utils/supabase/server";
import { getAdminUser, logAdminAction } from "@/utils/admin";
import { dbErrorMessage } from "@/utils/db-errors";
import type { HubFormState } from "@/utils/hub/form-state";
import { validateSignature, validateTemplate } from "@/utils/hub/template-rules";

// Templates and the signature (migration 529002). A template that fails lint (dollar amounts, em dashes, Eastern-time
// wording, links without https://, unknown tokens, missing subject prefix) can't be saved. Templates are switched off,
// never deleted, so the message log keeps its references. Every change is audit-logged.

const DENIED = "Your staff access couldn't be confirmed. Log in again.";
// audit_log.entity_id is a uuid; templates are keyed by text, so the key goes in before/after and the id is the nil uuid.
const NO_ID = "00000000-0000-0000-0000-000000000000";

export async function saveTemplate(existingKey: string | null, _prev: HubFormState, formData: FormData): Promise<HubFormState> {
  const admin = await getAdminUser();
  if (!admin) return { error: DENIED };
  const checked = validateTemplate(
    {
      key: formData.get("key"), name: formData.get("name"), audience: formData.get("audience"), subject: formData.get("subject"),
      body: formData.get("body"), attachments: formData.get("attachments"), flags: formData.getAll("flags").map(String),
      notes: formData.get("notes"), is_active: formData.get("is_active") ? "on" : "off",
    },
    { isNew: !existingKey },
  );
  if (!checked.ok) return { fieldErrors: checked.errors };
  const { key, is_active, ...rest } = checked.value;
  // one table with the LiftOff templates: audience is fixed to partners here, and "inactive" means archived
  const fields = { ...rest, audience: "partners" as const, archived_at: is_active ? null : new Date().toISOString(), updated_by: admin.id };
  const supabase = createClient(await cookies());

  if (existingKey) {
    const { data: before } = await supabase.from("liftoff_email_templates").select("*").eq("audience", "partners").eq("key", existingKey).maybeSingle();
    if (!before) return { error: "That template wasn't found." };
    const { error } = await supabase.from("liftoff_email_templates").update({ ...fields, version: (before.version ?? 1) + 1 }).eq("key", existingKey);
    if (error) return { error: dbErrorMessage(error, { audience: "staff", action: "save the template" }) };
    await logAdminAction({ actor: admin, action: "outreach.template_update", entityType: "template", entityId: NO_ID, before, after: { key: existingKey, ...fields } });
    revalidatePath("/admin/outreach/templates");
    revalidatePath(`/admin/outreach/templates/${existingKey}`);
    revalidatePath("/admin/outreach/mail-merge");
    return { success: "Template saved. Any edit means it needs a fresh test before real use." };
  }

  const { error } = await supabase.from("liftoff_email_templates").insert({ key, ...fields, created_by: admin.id });
  if (error) {
    if (error.code === "23505") return { fieldErrors: { key: "A template with that key already exists." } };
    return { error: dbErrorMessage(error, { audience: "staff", action: "add the template" }) };
  }
  await logAdminAction({ actor: admin, action: "outreach.template_add", entityType: "template", entityId: NO_ID, after: { key, ...fields } });
  revalidatePath("/admin/outreach/templates");
  revalidatePath("/admin/outreach/mail-merge");
  redirect(`/admin/outreach/templates/${key}`);
}

export async function saveSignature(_prev: HubFormState, formData: FormData): Promise<HubFormState> {
  const admin = await getAdminUser();
  if (!admin) return { error: DENIED };
  const checked = validateSignature({ text: formData.get("text"), html: formData.get("html") });
  if (!checked.ok) return { fieldErrors: checked.errors };
  const supabase = createClient(await cookies());
  const { data: before } = await supabase.from("signature").select("text, html").eq("id", 1).maybeSingle();
  const { error } = await supabase.from("signature").upsert({ id: 1, ...checked.value, updated_by: admin.id });
  if (error) return { error: dbErrorMessage(error, { audience: "staff", action: "save the signature" }) };
  await logAdminAction({ actor: admin, action: "outreach.signature", entityType: "signature", entityId: NO_ID, before, after: checked.value });
  revalidatePath("/admin/outreach/templates");
  revalidatePath("/admin/outreach/mail-merge");
  return { success: "Signature saved." };
}
