import { NextResponse, type NextRequest } from "next/server";
import { createAdminClient } from "@/utils/supabase/admin";
import { bridgeAuthorized, parseResults } from "@/utils/hub/mail/bridge";

// Outreach Hub mailer bridge, step 2. The script reports, per message, the Gmail draft id and thread id (or the error).
// record_draft_result only moves a message that is still `claimed`, so a repeated report changes nothing.

export const dynamic = "force-dynamic";

export async function POST(request: NextRequest) {
  if (!bridgeAuthorized(request.headers.get("authorization"), process.env.OUTREACH_BRIDGE_TOKEN)) {
    return NextResponse.json({ error: "unauthorized" }, { status: 401 });
  }
  let body: unknown;
  try { body = await request.json(); } catch { return NextResponse.json({ error: "body must be JSON" }, { status: 400 }); }
  const parsed = parseResults(body);
  if (!parsed.ok) return NextResponse.json({ error: parsed.error }, { status: 400 });

  const supabase = createAdminClient();
  const applied: Record<string, boolean> = {};
  for (const r of parsed.results) {
    const { data, error } = await supabase.rpc("record_draft_result", {
      p_message: r.id, p_ok: r.ok, p_draft_id: r.draftId, p_thread_id: r.threadId, p_error: r.error,
    });
    if (error) console.error("outreach result not recorded:", r.id, error.message);
    applied[r.id] = !error && data === true;
  }
  return NextResponse.json({ applied });
}
