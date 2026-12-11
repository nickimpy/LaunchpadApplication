import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { getTemplate } from "@/utils/hub/templates";
import { TemplateForm, type TemplateFormValues } from "@/components/admin/outreach-templates";
import { MarkTestedButton } from "@/components/admin/outreach-queue";

export const metadata: Metadata = { title: "Template | Launchpad Admin" };
export const dynamic = "force-dynamic";

/** Add (key "new") or edit one template. Mark tested only after reading a test draft of this exact wording in Gmail. */
export default async function TemplatePage({ params }: { params: Promise<{ key: string }> }) {
  const { key } = await params;
  const isNew = key === "new";
  const tpl = isNew ? null : await getTemplate(key);
  if (!isNew && !tpl) notFound();
  const values: TemplateFormValues = tpl
    ? { key: tpl.key, name: tpl.name, audience: tpl.audience, subject: tpl.subject, body: tpl.body, attachments: tpl.attachments.join(", "), flags: tpl.flags, notes: tpl.notes ?? "", is_active: tpl.is_active }
    : { key: null, name: "", audience: "partners", subject: "Launchpad: ", body: "{{Greeting}}\n\nI hope you're doing well!\n\nThank you!\n\n{{Signature}}", attachments: "", flags: [], notes: "", is_active: true };
  return (
    <>
      <p className="mb-3 text-xs"><Link className="text-teal-dark underline" href="/admin/outreach/templates">← Templates</Link></p>
      <h1 className="mb-4 text-2xl font-bold">{tpl ? tpl.name : "New template"}</h1>
      {tpl && (
        <div className="mb-6 max-w-3xl rounded-lg border border-grey-tint2 bg-white p-4 shadow-sm">
          <h2 className="mb-1 text-lg font-bold">Test before a real batch</h2>
          <p className="mb-2 text-xs">
            1. In Mail merge, pick this template and one organization, then Test to me first. 2. Wait for the draft in outreach@ (up to 5 minutes) and read it.
            3. Come back and mark it tested. Any edit to the text or the signature needs a new test.
          </p>
          <MarkTestedButton templateKey={tpl.key} />
        </div>
      )}
      <section className="max-w-3xl rounded-lg border border-grey-tint2 bg-white p-6 shadow-sm">
        <TemplateForm values={values} />
      </section>
    </>
  );
}
