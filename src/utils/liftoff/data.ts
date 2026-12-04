import "server-only";
import { cookies } from "next/headers";
import { createClient } from "@/utils/supabase/server";
import { findDuplicateGroups, normName, normPhone, pairKey } from "@/utils/duplicates";
import { liftoffAge, liftoffFlags, type LiftoffFlag, type LiftoffFlagKind } from "@/utils/liftoff/flags";
import {
  DEFAULT_LIFTOFF_RULES,
  isLiftoffStatus,
  type LiftoffRules,
  type LiftoffStatus,
} from "@/utils/liftoff/options";
import type { LiftoffEmailStatus } from "@/utils/liftoff/email";

// Reads for the LiftOff pages, through the staff member's own session so RLS
// (admin-only on every liftoff_ table) stays the gatekeeper. ~dozens to a few
// hundred rows per cycle, so filtering runs in memory like the Foundations list.

const APP_COLUMNS =
  "id, submission_id, submitted_at, first_name, last_name, preferred_name, email, phone, " +
  "date_of_birth, education, city, state, zip, answers, missing_from_sheet_at, synced_at, " +
  "status, status_changed_at, archived_at, archive_reason, archive_note, duplicate_of";

export type LiftoffApp = {
  id: string;
  submission_id: string;
  submitted_at: string | null;
  first_name: string | null;
  last_name: string | null;
  preferred_name: string | null;
  email: string | null;
  phone: string | null;
  date_of_birth: string | null;
  education: string | null;
  city: string | null;
  state: string | null;
  zip: string | null;
  answers: Record<string, string>;
  missing_from_sheet_at: string | null;
  synced_at: string;
  status: LiftoffStatus;
  status_changed_at: string | null;
  archived_at: string | null;
  archive_reason: string | null;
  archive_note: string | null;
  duplicate_of: string | null;
};

/** A flag staff marked resolved after talking to the applicant. */
export type ResolvedFlag = LiftoffFlag & { note: string; resolvedAt: string; resolvedBy: string };

type FlagReview = {
  application_id: string;
  kind: string;
  note: string;
  resolved_at: string;
  admin_users: { email: string; first_name: string | null; last_name: string | null } | null;
};

/** Live (not reopened) flag resolutions, keyed "applicationId|kind". Empty if the table isn't there yet. */
async function getFlagReviews(applicationId?: string): Promise<Map<string, FlagReview>> {
  const supabase = createClient(await cookies());
  let query = supabase
    .from("liftoff_flag_reviews")
    .select("application_id, kind, note, resolved_at, admin_users!liftoff_flag_reviews_resolved_by_fkey(email, first_name, last_name)")
    .is("reopened_at", null);
  if (applicationId) query = query.eq("application_id", applicationId);
  const { data } = await query;
  return new Map(((data ?? []) as unknown as FlagReview[]).map((r) => [`${r.application_id}|${r.kind}`, r]));
}

/** Split computed flags into still-open and resolved-by-staff. */
function splitFlags(appId: string, flags: LiftoffFlag[], reviews: Map<string, FlagReview>) {
  const open: LiftoffFlag[] = [];
  const resolved: ResolvedFlag[] = [];
  for (const f of flags) {
    const r = reviews.get(`${appId}|${f.kind}`);
    if (!r) open.push(f);
    else
      resolved.push({
        ...f,
        note: r.note,
        resolvedAt: r.resolved_at,
        resolvedBy:
          [r.admin_users?.first_name, r.admin_users?.last_name].filter(Boolean).join(" ") ||
          r.admin_users?.email ||
          "Staff",
      });
  }
  return { flags: open, resolvedFlags: resolved };
}

export type LiftoffRow = LiftoffApp & {
  name: string;
  age: number | null;
  /** Open flags only — resolved ones are in resolvedFlags. */
  flags: LiftoffFlag[];
  resolvedFlags: ResolvedFlag[];
  possibleDuplicate: boolean;
};

const fullName = (a: { first_name: string | null; last_name: string | null }) =>
  [a.first_name, a.last_name].filter(Boolean).join(" ") || "(no name)";

export async function getLiftoffRules(): Promise<LiftoffRules> {
  const supabase = createClient(await cookies());
  const { data } = await supabase
    .from("liftoff_settings")
    .select("value")
    .eq("key", "rules")
    .maybeSingle();
  return { ...DEFAULT_LIFTOFF_RULES, ...((data?.value as Partial<LiftoffRules>) ?? {}) };
}

/** Same person: same email, or (like Foundations) same DOB + same name or phone. */
function sameLiftoffApplicant(a: LiftoffApp, b: LiftoffApp): boolean {
  if (a.email && a.email === b.email) return true;
  if (!a.date_of_birth || a.date_of_birth !== b.date_of_birth) return false;
  if (normName(a.first_name ?? "", a.last_name ?? "") === normName(b.first_name ?? "", b.last_name ?? "")) {
    return true;
  }
  const pa = normPhone(a.phone);
  return pa.length === 10 && pa === normPhone(b.phone);
}

export type LiftoffView = "active" | "archived";

export type LiftoffFilters = {
  q: string;
  status: LiftoffStatus | "";
  flag: LiftoffFlagKind | "any" | "";
  view: LiftoffView;
};

export function parseLiftoffFilters(sp: Record<string, string | string[] | undefined>): LiftoffFilters {
  const one = (k: string) => {
    const v = sp[k];
    return (Array.isArray(v) ? v[0] : v ?? "").trim();
  };
  const status = one("status");
  const flag = one("flag");
  return {
    q: one("q"),
    status: isLiftoffStatus(status) ? status : "",
    flag: ["age", "advanced_degree", "location", "any"].includes(flag)
      ? (flag as LiftoffFilters["flag"])
      : "",
    view: one("view") === "archived" ? "archived" : "active",
  };
}

/**
 * Gender and degree mix of the applicant pool: not archived, not denied.
 * Gender is for reporting only (never used in review).
 */
function liftoffMix(apps: LiftoffApp[]) {
  const pool = apps.filter((a) => !a.archived_at && a.status !== "denied");
  const tally = (label: (a: LiftoffApp) => string) => {
    const m = new Map<string, number>();
    for (const a of pool) m.set(label(a), (m.get(label(a)) ?? 0) + 1);
    return m;
  };
  const genderKey = (a: LiftoffApp) =>
    Object.keys(a.answers).find((h) => h.trim().toLowerCase().startsWith("what gender identity"));
  const g = tally((a) => {
    const k = genderKey(a);
    return (k && a.answers[k]?.trim()) || "No answer";
  });
  const gender = [...g]
    .filter(([label]) => label !== "No answer")
    .map(([label, count]) => ({ label, count }))
    .sort((x, y) => y.count - x.count);

  // Bachelor's or higher (a Master's/PhD counts as having a bachelor's).
  const d = tally((a) =>
    !a.education ? "No answer" : /bachelor|advanced degree|master|ph\.?d/i.test(a.education) ? "has" : "not",
  );
  const degree = [
    { label: "Has a bachelor’s (or higher)", count: d.get("has") ?? 0, color: "#096e80" },
    { label: "No bachelor’s", count: d.get("not") ?? 0, color: "#f27e34" },
  ].filter((x) => x.count > 0);
  return { gender, degree };
}

export async function getLiftoffList(filters: LiftoffFilters) {
  const supabase = createClient(await cookies());
  const [rules, appsRes, dismissRes, reviews] = await Promise.all([
    getLiftoffRules(),
    supabase.from("liftoff_applications").select(APP_COLUMNS).order("submitted_at", { ascending: false }),
    supabase.from("liftoff_duplicate_dismissals").select("app_a, app_b"),
    getFlagReviews(),
  ]);
  if (appsRes.error) throw new Error(appsRes.error.message);
  const apps = (appsRes.data ?? []) as unknown as LiftoffApp[];
  const dismissed = new Set((dismissRes.data ?? []).map((d) => pairKey(d.app_a, d.app_b)));

  const active = apps.filter((a) => !a.archived_at);
  const duplicateGroups = findDuplicateGroups(active, dismissed, sameLiftoffApplicant);
  const inGroup = new Set(duplicateGroups.flat().map((a) => a.id));

  const rows: LiftoffRow[] = apps.map((a) => ({
    ...a,
    name: fullName(a),
    age: liftoffAge(a.date_of_birth, rules),
    ...splitFlags(a.id, liftoffFlags(a, rules), reviews),
    possibleDuplicate: inGroup.has(a.id),
  }));

  const statusCounts = Object.fromEntries(
    rows.filter((r) => !r.archived_at).reduce((m, r) => m.set(r.status, (m.get(r.status) ?? 0) + 1), new Map<string, number>()),
  ) as Partial<Record<LiftoffStatus, number>>;

  const q = filters.q.toLowerCase();
  const visible = rows.filter((r) => {
    if (filters.view === "archived" ? !r.archived_at : r.archived_at) return false;
    if (filters.status && r.status !== filters.status) return false;
    // Denied applicants drop out of the working list. They're still one click
    // away (the Denied tile), and a search still finds them.
    if (!filters.status && !q && filters.view === "active" && r.status === "denied") return false;
    if (filters.flag === "any" && r.flags.length === 0) return false;
    if (filters.flag && filters.flag !== "any" && !r.flags.some((f) => f.kind === filters.flag)) return false;
    if (q) {
      const hay = [r.name, r.preferred_name, r.email, r.phone, r.city, r.state, r.zip]
        .filter(Boolean)
        .join(" ")
        .toLowerCase();
      if (!hay.includes(q)) return false;
    }
    return true;
  });

  const rowById = new Map(rows.map((r) => [r.id, r]));
  return {
    rules,
    rows: visible,
    counts: {
      active: rows.filter((r) => !r.archived_at && r.status !== "denied").length,
      archived: rows.filter((r) => r.archived_at).length,
      flagged: rows.filter((r) => !r.archived_at && r.status !== "denied" && r.flags.length > 0).length,
      status: statusCounts,
    },
    duplicateGroups: duplicateGroups.map((g) => g.map((a) => rowById.get(a.id)!)),
    charts: liftoffMix(apps),
  };
}

export type LiftoffNote = { id: string; body: string; createdAt: string; author: string };
export type LiftoffSentEmail = {
  id: string;
  recipient: string;
  subject: string;
  body: string;
  status: LiftoffEmailStatus;
  error: string | null;
  sentAt: string;
  sentBy: string;
};
export type LiftoffActivity = { id: number; action: string; actor: string; at: string; after: unknown };

export async function getLiftoffProfile(id: string) {
  if (!/^[0-9a-f-]{36}$/i.test(id)) return null;
  const supabase = createClient(await cookies());
  const [rules, appRes, notesRes, auditRes, emailsRes, reviews] = await Promise.all([
    getLiftoffRules(),
    supabase.from("liftoff_applications").select(APP_COLUMNS).eq("id", id).maybeSingle(),
    supabase
      .from("liftoff_notes")
      .select("id, body, created_at, admin_users(email, first_name, last_name)")
      .eq("application_id", id)
      .order("created_at", { ascending: false }),
    supabase
      .from("audit_log")
      .select("id, action, actor_email, created_at, after")
      .eq("entity_type", "liftoff_application")
      .eq("entity_id", id)
      .order("created_at", { ascending: false })
      .limit(50),
    supabase
      .from("liftoff_emails")
      .select("id, recipient, subject, body, status, error, sent_at, admin_users(email, first_name, last_name)")
      .eq("application_id", id)
      .order("sent_at", { ascending: false }),
    getFlagReviews(id),
  ]);
  if (!appRes.data) return null;
  const app = appRes.data as unknown as LiftoffApp;

  type NoteRow = {
    id: string;
    body: string;
    created_at: string;
    admin_users: { email: string; first_name: string | null; last_name: string | null } | null;
  };
  const notes: LiftoffNote[] = ((notesRes.data ?? []) as unknown as NoteRow[]).map((n) => ({
    id: n.id,
    body: n.body,
    createdAt: n.created_at,
    author:
      [n.admin_users?.first_name, n.admin_users?.last_name].filter(Boolean).join(" ") ||
      n.admin_users?.email ||
      "Staff",
  }));
  const activity: LiftoffActivity[] = (auditRes.data ?? []).map((a) => ({
    id: a.id as number,
    action: a.action as string,
    actor: (a.actor_email as string) ?? "",
    at: a.created_at as string,
    after: a.after,
  }));

  type EmailRow = Omit<LiftoffSentEmail, "sentBy" | "sentAt"> & {
    sent_at: string;
    admin_users: { email: string; first_name: string | null; last_name: string | null } | null;
  };
  // A missing table (migration not run yet) just means no history.
  const emails: LiftoffSentEmail[] = ((emailsRes.data ?? []) as unknown as EmailRow[]).map((e) => ({
    id: e.id,
    recipient: e.recipient,
    subject: e.subject,
    body: e.body,
    status: e.status,
    error: e.error,
    sentAt: e.sent_at,
    sentBy:
      [e.admin_users?.first_name, e.admin_users?.last_name].filter(Boolean).join(" ") ||
      e.admin_users?.email ||
      "Staff",
  }));

  return {
    app,
    emails,
    name: fullName(app),
    age: liftoffAge(app.date_of_birth, rules),
    ...splitFlags(app.id, liftoffFlags(app, rules), reviews),
    notes,
    activity,
  };
}
export type LiftoffProfile = NonNullable<Awaited<ReturnType<typeof getLiftoffProfile>>>;

export type LiftoffTemplate = {
  id: string;
  name: string;
  subject: string;
  body: string;
  archived_at: string | null;
  updated_at: string;
};

/** Email templates, active first then archived, each alphabetical. */
export async function getLiftoffTemplates(): Promise<{ templates: LiftoffTemplate[]; ready: boolean }> {
  const supabase = createClient(await cookies());
  const { data, error } = await supabase
    .from("liftoff_email_templates")
    .select("id, name, subject, body, archived_at, updated_at")
    .order("name");
  if (error) return { templates: [], ready: false };
  const t = (data ?? []) as LiftoffTemplate[];
  return { templates: [...t.filter((x) => !x.archived_at), ...t.filter((x) => x.archived_at)], ready: true };
}

export type LiftoffEmailRecipient = {
  id: string;
  name: string;
  first_name: string | null;
  last_name: string | null;
  preferred_name: string | null;
  email: string | null;
  status: LiftoffStatus;
  archived: boolean;
};

/** The applicants picked for an email, in name order. */
export async function getLiftoffRecipients(ids: string[]): Promise<LiftoffEmailRecipient[]> {
  const valid = ids.filter((x) => /^[0-9a-f-]{36}$/i.test(x));
  if (valid.length === 0) return [];
  const supabase = createClient(await cookies());
  const { data } = await supabase
    .from("liftoff_applications")
    .select("id, first_name, last_name, preferred_name, email, status, archived_at")
    .in("id", valid);
  return (data ?? [])
    .map((a) => ({
      id: a.id as string,
      name: fullName(a as { first_name: string | null; last_name: string | null }),
      first_name: a.first_name as string | null,
      last_name: a.last_name as string | null,
      preferred_name: a.preferred_name as string | null,
      email: a.email as string | null,
      status: a.status as LiftoffStatus,
      archived: Boolean(a.archived_at),
    }))
    .sort((a, b) => a.name.localeCompare(b.name));
}
