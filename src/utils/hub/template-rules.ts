// Outreach Hub: rules for saving a template and the signature. Pure (no server-only, no database), so the Templates
// editor, the server actions and the tests share one definition. Run: node --test src/utils/hub/test/template-rules.test.ts
//
// A template that fails these cannot be saved. The batch planner runs the same lint again on every rendered message.

import { MM, lint } from "./mail/merge.ts";
import type { Checked, FieldErrors } from "./org-rules.ts";

// Hub templates are partner (organization) email only. Applicant templates stay on the LiftOff Email templates page: same table, no overlap.
export const TEMPLATE_AUDIENCES = ["partners"] as const;
export const TEMPLATE_FLAGS = ["ignore-next-step", "skip-replied", "pool:liftoff", "plain"] as const;
export const FLAG_LABELS: Record<(typeof TEMPLATE_FLAGS)[number], string> = {
  "ignore-next-step": "Send even when the Next Step says we are waiting",
  "skip-replied": "Skip orgs that wrote to us in the last 30 days",
  "pool:liftoff": "Offer windows from the LiftOff pool",
  plain: "Plain text only (no HTML body)",
};
/** Tokens the planner fills. Anything else would block every message, so it is caught at save time. */
export const KNOWN_TOKENS = ["greeting", "org", "school", "unit", "contact first", "signature", "window 1", "window 2", "window 3", "windows"];

export type TemplateInput = {
  key: string; name: string; audience: (typeof TEMPLATE_AUDIENCES)[number]; subject: string; body: string;
  attachments: string[]; flags: string[]; notes: string | null; is_active: boolean;
};

const clean = (v: unknown) => String(v ?? "").trim();

/** Links that do not start with https:// (http:// links and bare domains like clicksy.link/lp/sc2). */
export function insecureLinks(text: string): string[] {
  const out = new Set<string>();
  for (const m of text.matchAll(/\bhttp:\/\/[^\s<>"')]+/gi)) out.add(m[0]);
  // bare domain with a path or a www. prefix, not already part of an https:// link or an email address
  const bare = /(^|[\s(<"'])((?:www\.)?[a-z0-9-]+(?:\.[a-z0-9-]+)*\.(?:org|com|net|edu|link|io|gov|us|co)(?:\/[^\s<>"')]*)?)/gi;
  for (const m of text.matchAll(bare)) {
    const link = m[2];
    if (/^www\./i.test(link) || link.includes("/")) out.add(link.replace(/[.,;:!?]+$/, ""));
  }
  return [...out];
}

export function unknownTokens(text: string): string[] {
  const out = new Set<string>();
  for (const m of text.matchAll(/\{\{\s*([^}]+?)\s*\}\}/g)) if (!KNOWN_TOKENS.includes(m[1].toLowerCase())) out.add(m[1]);
  return [...out];
}

/** Problems in subject and body as Jay would read them: lint (dollar amounts, em dashes, Eastern-time wording, subject prefix), links, tokens. */
export function templateProblems(subject: string, body: string): string[] {
  const problems = lint(subject, body.split(/\{\{\s*signature\s*\}\}/i).join(""), {}, MM);
  const links = insecureLinks(`${subject}\n${body}`);
  if (links.length) problems.push(`links must start with https:// (${links.join(", ")})`);
  const tokens = unknownTokens(`${subject}\n${body}`);
  if (tokens.length) problems.push(`unknown token: ${tokens.map((t) => `{{${t}}}`).join(", ")}`);
  if (/\[PLACEHOLDER|\[Jay fills in|\[confirm/i.test(`${subject}\n${body}`)) problems.push("still has placeholder text");
  return problems;
}

export function validateTemplate(input: Record<string, unknown>, opts: { isNew: boolean }): Checked<TemplateInput> {
  const errors: FieldErrors = {};
  const key = clean(input.key).toLowerCase();
  const name = clean(input.name);
  const audience = clean(input.audience) || "partners";
  const subject = clean(input.subject);
  const body = String(input.body ?? "").replace(/\r\n/g, "\n").trim();
  const attachments = clean(input.attachments).split(/[\s,]+/).filter(Boolean);
  const flags = (Array.isArray(input.flags) ? input.flags : clean(input.flags).split(",")).map(clean).filter(Boolean);
  const notes = clean(input.notes);

  if (opts.isNew && !/^[a-z0-9][a-z0-9-]{1,59}$/.test(key)) errors.key = "Use lowercase letters, numbers and dashes, like liftoff-intro.";
  if (!name || name.length > 120) errors.name = "Give it a name under 120 characters.";
  if (!(TEMPLATE_AUDIENCES as readonly string[]).includes(audience)) errors.audience = "Pick an audience from the list.";
  if (!subject || subject.length > 200) errors.subject = "Write a subject under 200 characters.";
  if (!body || body.length > 10000) errors.body = "Write a body under 10,000 characters.";
  if (body && !/\{\{\s*signature\s*\}\}/i.test(body)) errors.body = "End the body with {{Signature}} so Jay's signature is added.";
  if (flags.some((f) => !(TEMPLATE_FLAGS as readonly string[]).includes(f))) errors.flags = "Unknown option.";
  if (attachments.some((a) => !/^[A-Za-z0-9_-]{10,}$/.test(a))) errors.attachments = "Attachments are Google Drive file ids, separated by commas.";
  if (notes.length > 1000) errors.notes = "Keep notes under 1,000 characters.";
  if (subject && body && !errors.body) {
    const problems = templateProblems(subject, body);
    if (problems.length) errors.body = `Fix before saving: ${problems.join("; ")}.`;
  }

  if (Object.keys(errors).length) return { ok: false, errors };
  return {
    ok: true,
    value: {
      key, name, audience: audience as TemplateInput["audience"], subject, body, attachments, flags,
      notes: notes || null, is_active: clean(input.is_active) !== "off" && input.is_active !== false,
    },
  };
}

export function validateSignature(input: { text: unknown; html: unknown }): Checked<{ text: string; html: string | null }> {
  const text = String(input.text ?? "").replace(/\r\n/g, "\n").trim();
  const html = String(input.html ?? "").trim();
  const errors: FieldErrors = {};
  if (!text || text.length > 2000) errors.text = "The plain signature is required (under 2,000 characters).";
  if (html.length > 20000) errors.html = "The HTML signature is too long.";
  if (/<script|on\w+\s*=|javascript:/i.test(html)) errors.html = "The HTML signature can't contain scripts.";
  const links = insecureLinks(`${text}\n${html.replace(/https:\/\/[^\s"'<>]+/gi, "")}`);
  if (links.length) errors.text = `Links must start with https:// (${links.join(", ")}).`;
  if (/\u2014/.test(text + html)) errors.text = "No em dashes.";
  if (Object.keys(errors).length) return { ok: false, errors };
  return { ok: true, value: { text, html: html || null } };
}
