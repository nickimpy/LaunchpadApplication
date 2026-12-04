import { type NextRequest, NextResponse } from "next/server";
import mammoth from "mammoth";
import { getAdminUser } from "@/utils/admin";
import { getLiftoffFile } from "@/utils/liftoff/files";
import { driveDownload } from "@/utils/liftoff/google";

// Streams a LiftOff resume/transcript from Drive to signed-in staff, for the
// viewer on the applicant profile. Re-checks admin access itself: route
// handlers don't run inside the (admin) layout.
//
// Only PDFs and plain images are served inline (so they can be shown in the
// page). Word files are converted to simple HTML (mammoth) and shown in a
// sandboxed frame. Everything else downloads — an uploaded HTML or SVG file
// must never render on our own domain.

export const dynamic = "force-dynamic";
export const maxDuration = 30;

const INLINE = new Set(["application/pdf", "image/png", "image/jpeg", "image/gif", "image/webp"]);
const DOCX = "application/vnd.openxmlformats-officedocument.wordprocessingml.document";

const disposition = (type: "inline" | "attachment", name: string) =>
  `${type}; filename="${name.replace(/[^\x20-\x7e]|"/g, "_")}"; filename*=UTF-8''${encodeURIComponent(name)}`;

const escapeHtml = (s: string) =>
  s.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");

export async function GET(request: NextRequest, { params }: { params: Promise<{ fileId: string }> }) {
  const admin = await getAdminUser();
  if (!admin) return new NextResponse("Not found", { status: 404 });

  const { fileId } = await params;
  let file;
  try {
    file = await getLiftoffFile(fileId);
  } catch (e) {
    return new NextResponse(e instanceof Error ? e.message : "Couldn't reach Google Drive.", { status: 502 });
  }
  if (!file) return new NextResponse("Not found", { status: 404 });

  const { bytes, mimeType } = await driveDownload(file);
  const download = request.nextUrl.searchParams.get("download") === "1";
  const headers: Record<string, string> = { "cache-control": "private, no-store" };

  if (!download && mimeType === DOCX) {
    const { value } = await mammoth.convertToHtml({ buffer: Buffer.from(bytes) });
    // mammoth builds its own markup (it never passes raw HTML through), but
    // link targets come from the document: keep only web and mail links.
    const body = value.replace(/href="([^"]*)"/g, (_, href: string) =>
      /^(https?:|mailto:)/i.test(href) ? `href="${href}" target="_blank" rel="noreferrer noopener"` : "",
    );
    const html = `<!doctype html><html lang="en"><head><meta charset="utf-8"><title>${escapeHtml(file.name)}</title>
<style>body{font-family:system-ui,sans-serif;font-size:15px;line-height:1.3;color:#333;max-width:52rem;margin:24px auto;padding:0 24px}
table{border-collapse:collapse}td,th{border:1px solid #ccc;padding:3px 6px;vertical-align:top}img{max-width:100%}
.note{font-size:12px;color:#636466;border-bottom:1px solid #ddd;padding-bottom:9px;margin-bottom:18px}</style></head>
<body><p class="note">Word document shown as text — layout may differ from the original. Download it for the exact formatting.</p>${body}</body></html>`;
    return new NextResponse(html, { headers: { ...headers, "content-type": "text/html; charset=utf-8" } });
  }

  const inline = !download && INLINE.has(mimeType);
  return new NextResponse(bytes, {
    headers: {
      ...headers,
      "content-type": inline ? mimeType : "application/octet-stream",
      "content-disposition": disposition(inline ? "inline" : "attachment", file.name),
    },
  });
}
