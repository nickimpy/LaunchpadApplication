import { NextResponse, type NextRequest } from "next/server";
import { createAdminClient } from "@/utils/supabase/admin";
import { bridgeAuthorized, toOutbox } from "@/utils/hub/mail/bridge";

// Outreach Hub mailer bridge, step 1. The Apps Script (running as outreach@) calls this to claim queued messages and make
// Gmail drafts from them. Each message is handed to exactly one caller (claim_outbox uses skip locked), so two overlapping
// runs never draft the same email twice. It only ever returns what a draft needs: no org names, no contact ids.
//
// Auth: `Authorization: Bearer $OUTREACH_BRIDGE_TOKEN` (32+ characters). Without the variable the route refuses everything.

export const dynamic = "force-dynamic";

export async function POST(request: NextRequest) {
  if (!bridgeAuthorized(request.headers.get("authorization"), process.env.OUTREACH_BRIDGE_TOKEN)) {
    return NextResponse.json({ error: "unauthorized" }, { status: 401 });
  }
  const { data, error } = await createAdminClient().rpc("claim_outbox", { take: 40 });
  if (error) {
    console.error("outreach outbox claim failed:", error.message);
    return NextResponse.json({ error: "claim failed" }, { status: 500 });
  }
  return NextResponse.json({ messages: toOutbox(data ?? []) });
}
