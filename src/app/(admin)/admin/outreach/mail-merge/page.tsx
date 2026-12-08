import type { Metadata } from "next";
import Link from "next/link";
import { getMergeOrgs } from "@/utils/hub/partners";
import { orgToRow } from "@/utils/hub/mail/org-row";
import { MailMergePreview } from "@/components/admin/outreach-mail-merge";

export const metadata: Metadata = { title: "Mail merge — Launchpad Admin" };
export const dynamic = "force-dynamic";

/** Preview only: shows who an email would go to and what the rules would catch. Nothing is sent or saved from this page. */
export default async function MailMergePage() {
  const orgs = await getMergeOrgs();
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
        Pick an organization, check who it goes to, and see what the rules would catch before anything is drafted.
        This page only previews: it cannot send, and it does not save the template.
      </p>
      <MailMergePreview items={items} />
    </>
  );
}
