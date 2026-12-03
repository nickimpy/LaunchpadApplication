import "server-only";
import { createAdminClient } from "@/utils/supabase/admin";
import { readSheetTab, serviceAccount } from "@/utils/liftoff/google";
import { parseLiftoffSheet } from "@/utils/liftoff/parse";
import {
  DEFAULT_LIFTOFF_SHEET_ID,
  DEFAULT_LIFTOFF_SHEET_TAB,
  LIFTOFF_SYNC_STALE_MS,
} from "@/utils/liftoff/options";

// Pulls the LiftOff Sheet into liftoff_applications. ONE-WAY: the app never
// writes to the Sheet. Only the columns copied from the Sheet are written —
// status, notes and archive are staff-owned and a sync never touches them.
//
// Runs (1) when the LiftOff list is opened and the last sync is >5 min old,
// (2) from the "Sync now" button, (3) in the daily cron. Service-role client:
// the cron has no session, and the caller has already checked staff access.

export type SyncResult = {
  ok: boolean;
  at: string;
  added: number;
  updated: number;
  missing: number;
  skipped: number;
  error?: string;
  missingColumns?: string[];
};

export const liftoffSyncConfigured = () => serviceAccount() !== null;

export async function syncLiftoff(): Promise<SyncResult> {
  const supabase = createAdminClient();
  const at = new Date().toISOString();
  const base = { at, added: 0, updated: 0, missing: 0, skipped: 0 };

  let result: SyncResult;
  try {
    const values = await readSheetTab(
      process.env.LIFTOFF_SHEET_ID || DEFAULT_LIFTOFF_SHEET_ID,
      process.env.LIFTOFF_SHEET_TAB || DEFAULT_LIFTOFF_SHEET_TAB,
    );
    const { rows, skipped, missingColumns } = parseLiftoffSheet(values);
    if (missingColumns.includes("submission id")) {
      throw new Error("The Sheet has no “Submission ID” column, so nothing could be matched.");
    }

    const { data: existing, error: readErr } = await supabase
      .from("liftoff_applications")
      .select("id, submission_id, missing_from_sheet_at");
    if (readErr) throw new Error(`Database read failed: ${readErr.message}`);
    const known = new Set((existing ?? []).map((r) => r.submission_id as string));

    if (rows.length > 0) {
      const { error } = await supabase.from("liftoff_applications").upsert(
        rows.map((r) => ({ ...r, synced_at: at, missing_from_sheet_at: null })),
        { onConflict: "submission_id" },
      );
      if (error) throw new Error(`Database write failed: ${error.message}`);
    }

    // Rows that vanished from the Sheet are kept and flagged, never deleted.
    // Skipped entirely when the Sheet came back empty: that's far more likely
    // a wrong tab or a permissions hiccup than everyone being deleted.
    const inSheet = new Set(rows.map((r) => r.submission_id));
    const gone = (existing ?? []).filter(
      (r) => !inSheet.has(r.submission_id as string) && !r.missing_from_sheet_at,
    );
    if (rows.length > 0 && gone.length > 0) {
      await supabase
        .from("liftoff_applications")
        .update({ missing_from_sheet_at: at })
        .in("id", gone.map((r) => r.id as string));
    }

    const added = rows.filter((r) => !known.has(r.submission_id)).length;
    result = {
      ...base,
      ok: true,
      added,
      updated: rows.length - added,
      missing: rows.length > 0 ? gone.length : 0,
      skipped,
      missingColumns: missingColumns.length ? missingColumns : undefined,
    };
  } catch (e) {
    result = { ...base, ok: false, error: e instanceof Error ? e.message : String(e) };
    console.error("liftoff sync failed", result.error);
  }

  await supabase
    .from("liftoff_settings")
    .upsert({ key: "last_sync", value: result, updated_at: at }, { onConflict: "key" });
  return result;
}

export async function lastSync(): Promise<SyncResult | null> {
  const { data } = await createAdminClient()
    .from("liftoff_settings")
    .select("value")
    .eq("key", "last_sync")
    .maybeSingle();
  return (data?.value as SyncResult | undefined) ?? null;
}

/** Sync if Google is connected and the last attempt is older than 5 minutes. */
export async function syncIfStale(): Promise<SyncResult | null> {
  if (!liftoffSyncConfigured()) return null;
  const last = await lastSync();
  if (last && Date.now() - new Date(last.at).getTime() < LIFTOFF_SYNC_STALE_MS) return last;
  return syncLiftoff();
}
