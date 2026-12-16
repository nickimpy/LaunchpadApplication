import "server-only";
import { cookies } from "next/headers";
import { createClient } from "@/utils/supabase/server";
import type { BatchSummary } from "@/utils/hub/queue-rules";

// Outreach Hub: reads for the send queue (migration 529002). The Apps Script mailer moves messages from queued to claimed to
// drafted through /api/hub/bridge/outbox and /api/hub/bridge/results. This page only reads that state. RLS (is_admin).

export type QueueMessage = {
  id: string; status: string; skip_reason: string | null; error: string | null; subject: string | null;
  draft_id: string | null; drafted_at: string | null; claimed_at: string | null; created_at: string;
  orgs: { id: string; name: string } | null;
};

export async function getBatches(limit = 30): Promise<{ rows: BatchSummary[]; error: string | null }> {
  const supabase = createClient(await cookies());
  const { data, error } = await supabase.from("message_batch_summary").select("*").order("created_at", { ascending: false }).limit(limit);
  return { rows: (data ?? []) as BatchSummary[], error: error ? error.message : null };
}

export async function getBatchMessages(batchId: string): Promise<QueueMessage[]> {
  if (!/^[0-9a-f-]{36}$/i.test(batchId)) return [];
  const supabase = createClient(await cookies());
  const { data } = await supabase
    .from("messages")
    .select("id, status, skip_reason, error, subject, draft_id, drafted_at, claimed_at, created_at, orgs(id, name)")
    .eq("batch_id", batchId)
    .order("created_at")
    .limit(500);
  return (data ?? []) as unknown as QueueMessage[];
}
