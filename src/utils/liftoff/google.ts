import "server-only";
import { createSign } from "node:crypto";

// Minimal Google service-account client: signs a JWT with the account's key,
// trades it for an access token, and reads a Sheet range. No SDK — this is
// the whole of what we need, and it keeps the bundle and the dependency list
// small.
//
// Credentials: GOOGLE_SERVICE_ACCOUNT_JSON in Vercel = the entire JSON key file
// downloaded from Google Cloud (Nick pastes it himself; it never goes in chat
// or the repo). The service account only sees files shared with its address.

type ServiceAccount = { client_email: string; private_key: string };

export function serviceAccount(): ServiceAccount | null {
  const raw = process.env.GOOGLE_SERVICE_ACCOUNT_JSON;
  if (!raw) return null;
  try {
    const parsed = JSON.parse(raw) as Partial<ServiceAccount>;
    if (!parsed.client_email || !parsed.private_key) return null;
    return { client_email: parsed.client_email, private_key: parsed.private_key };
  } catch {
    console.error("GOOGLE_SERVICE_ACCOUNT_JSON is not valid JSON");
    return null;
  }
}

/** The service account's address, to show staff who to share the Sheet with. */
export const serviceAccountEmail = () => serviceAccount()?.client_email ?? null;

const b64url = (input: string | Buffer) =>
  Buffer.from(input).toString("base64").replace(/=+$/, "").replace(/\+/g, "-").replace(/\//g, "_");

let cached: { token: string; expires: number } | null = null;

async function accessToken(sa: ServiceAccount): Promise<string> {
  if (cached && cached.expires > Date.now() + 60_000) return cached.token;
  const now = Math.floor(Date.now() / 1000);
  const header = b64url(JSON.stringify({ alg: "RS256", typ: "JWT" }));
  const claims = b64url(
    JSON.stringify({
      iss: sa.client_email,
      scope: "https://www.googleapis.com/auth/spreadsheets.readonly",
      aud: "https://oauth2.googleapis.com/token",
      iat: now,
      exp: now + 3600,
    }),
  );
  const signer = createSign("RSA-SHA256");
  signer.update(`${header}.${claims}`);
  const signature = b64url(signer.sign(sa.private_key));

  const res = await fetch("https://oauth2.googleapis.com/token", {
    method: "POST",
    headers: { "content-type": "application/x-www-form-urlencoded" },
    body: new URLSearchParams({
      grant_type: "urn:ietf:params:oauth:grant-type:jwt-bearer",
      assertion: `${header}.${claims}.${signature}`,
    }),
    cache: "no-store",
  });
  const body = (await res.json()) as { access_token?: string; expires_in?: number; error_description?: string };
  if (!res.ok || !body.access_token) {
    throw new Error(`Google sign-in failed: ${body.error_description ?? res.status}`);
  }
  cached = { token: body.access_token, expires: Date.now() + (body.expires_in ?? 3600) * 1000 };
  return body.access_token;
}

/** All values in one tab, as strings (first row = headers). */
export async function readSheetTab(sheetId: string, tab: string): Promise<string[][]> {
  const sa = serviceAccount();
  if (!sa) throw new Error("Google isn't connected yet (GOOGLE_SERVICE_ACCOUNT_JSON is not set).");
  const token = await accessToken(sa);
  const range = encodeURIComponent(`'${tab.replace(/'/g, "''")}'`);
  const res = await fetch(
    `https://sheets.googleapis.com/v4/spreadsheets/${sheetId}/values/${range}?valueRenderOption=FORMATTED_VALUE`,
    { headers: { authorization: `Bearer ${token}` }, cache: "no-store" },
  );
  if (res.status === 403 || res.status === 404) {
    throw new Error(
      `Google says the Sheet isn't shared with ${sa.client_email} (or the tab “${tab}” doesn't exist). Share it with that address as Viewer.`,
    );
  }
  if (!res.ok) throw new Error(`Couldn't read the Sheet (Google error ${res.status}).`);
  const body = (await res.json()) as { values?: string[][] };
  return body.values ?? [];
}
