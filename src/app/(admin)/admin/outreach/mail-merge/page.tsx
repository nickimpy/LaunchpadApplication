import type { Metadata } from "next";
import Link from "next/link";
import { getMergeOrgs } from "@/utils/hub/partners";
import { orgToRow } from "@/utils/hub/mail/org-row";
import { MailMergePreview } from "@/components/admin/outreach-mail-merge";
import { getSignature, getTemplates } from "@/utils/hub/templates";

export const metadata: Metadata = { title: "Mail merge — Launchpad Admin" };
export const dynamic = "force-dynamic";

/**
 * Mail merge: pick a saved template and organizations, see who each email goes to and what the rules catch, then queue
 * drafts (queueBatch). The Apps Script mailer turns queued messages into Gmail drafts. Nothing is sent from the portal.
 */
export default async function MailMergePage() {
  const [orgs, templates, signature] = await Promise.all([getMergeOrgs(), getTemplates({ activeOnly: true }), getSignature()]);
  const items = orgs.map((o) => ({
    id: o.id,
    name: o.name,
    status: o.status,
    pipeline: o.pipeline,
    row: orgToRow(o, o.org_contacts),
  }));
  return (
    <>
      <p className="mb-3 text-xs">
        <Link className="text-teal-dark underline" href="/admin/outreach">← Partners</Link>
      </p>
      <h1 className="mb-1 text-2xl font-bold">Mail merge</h1>
      <p className="mb-6 text-xs">
        Pick a template and organizations, check who each email goes to and what the rules catch, then queue drafts.
        Queued drafts appear in outreach@ Gmail for you to read and send. This page never sends.
      </p>
      <MailMergePreview
        items={items}
        templates={templates.rows.map((t) => ({ key: t.key, name: t.name, audience: t.audience, subject: t.subject, body: t.body }))}
        signature={signature?.text ?? null}
      />
    </>
  );
}
