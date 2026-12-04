import "server-only";
import { randomUUID } from "node:crypto";
import { createAdminClient } from "@/utils/supabase/admin";
import { sendEmail, emailDryRun } from "@/utils/notify/providers";
import { plainTextEmailHtml } from "@/utils/notify/templates";
import {
  LIFTOFF_EMAIL_PER_RECIPIENT_DAILY,
  fillMergeFields,
  type LiftoffEmailStatus,
  type MergePerson,
} from "@/utils/liftoff/email";

// Sends a staff-written LiftOff email to each applicant, one at a time, and
// keeps a liftoff_emails row for every attempt (that table is the history on
// the profile). Uses the portal's sender, so From/Reply-To match every other
// Launchpad email. With no mail provider configured (e.g. a preview deploy)
// nothing leaves; rows are kept as 'dry_run'.
//
// Never throws for a single bad address — one failure doesn't stop the rest.

export type LiftoffRecipient = MergePerson & { id: string };

export async function sendLiftoffEmails(args: {
  recipients: LiftoffRecipient[];
  subject: string;
  body: string;
  templateId: string | null;
  sentBy: string;
}): Promise<{ sent: string[]; failed: number; capped: number; dryRun: boolean }> {
  const supabase = createAdminClient();
  const batchId = args.recipients.length > 1 ? randomUUID() : null;
  const since = new Date(Date.now() - 24 * 60 * 60 * 1000).toISOString();
  const dryRun = emailDryRun();
  const sent: string[] = [];
  let failed = 0;
  let capped = 0;
  const seen = new Set<string>();

  for (const r of args.recipients) {
    const to = (r.email ?? "").trim().toLowerCase();
    if (!to || seen.has(to)) continue; // one copy per inbox, even if two submissions share it
    seen.add(to);

    const subject = fillMergeFields(args.subject, r).replace(/\s+/g, " ").trim();
    const body = fillMergeFields(args.body, r).trim();

    let status: LiftoffEmailStatus;
    let error: string | null = null;
    const { count } = await supabase
      .from("liftoff_emails")
      .select("id", { count: "exact", head: true })
      .eq("recipient", to)
      .in("status", ["sent", "dry_run"])
      .gte("sent_at", since);
    if ((count ?? 0) >= LIFTOFF_EMAIL_PER_RECIPIENT_DAILY) {
      status = "capped";
      error = `Already ${count} emails to this address in 24 hours`;
      capped += 1;
    } else {
      const result = await sendEmail({ to, subject, text: body, html: plainTextEmailHtml(body) });
      if (result.ok) {
        status = dryRun ? "dry_run" : "sent";
        sent.push(r.id);
      } else {
        status = "failed";
        error = result.error;
        failed += 1;
      }
    }

    const { error: logErr } = await supabase.from("liftoff_emails").insert({
      application_id: r.id,
      template_id: args.templateId,
      batch_id: batchId,
      recipient: to,
      subject,
      body,
      status,
      error,
      sent_by: args.sentBy,
    });
    if (logErr) console.error("liftoff_emails insert failed", logErr.message);
  }
  return { sent, failed, capped, dryRun };
}
