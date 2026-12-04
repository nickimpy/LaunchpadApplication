import "server-only";
import { driveGet, driveList, type DriveFile } from "@/utils/liftoff/google";
import { parseDriveFolderTitle } from "@/utils/liftoff/parse";
import { normName } from "@/utils/duplicates";
import { DEFAULT_LIFTOFF_DRIVE_FOLDER_ID } from "@/utils/liftoff/options";

// Resumes and transcripts from the LiftOff Drive folder. JotForm's Drive
// integration makes one subfolder per submission titled "First Last
// MM-DD-YYYY", so files are matched to an applicant by date of birth + name
// (the same pair the duplicate check trusts). Only READ access is used.

export const liftoffDriveFolderId = () =>
  process.env.LIFTOFF_DRIVE_FOLDER_ID || DEFAULT_LIFTOFF_DRIVE_FOLDER_ID;

const FOLDER = "application/vnd.google-apps.folder";
const q = (s: string) => s.replace(/\\/g, "\\\\").replace(/'/g, "\\'");

export type FileKind = "resume" | "transcript" | "file";
export type ApplicantFile = DriveFile & { kind: FileKind };

/** Last path segment of a JotForm upload URL, decoded: "…/Dorian's%20Resume.docx" → "Dorian's Resume.docx". */
const uploadName = (url?: string) => {
  if (!url) return "";
  try {
    return decodeURIComponent(url.split("/").pop() ?? "").trim().toLowerCase();
  } catch {
    return (url.split("/").pop() ?? "").trim().toLowerCase();
  }
};

export async function getApplicantFiles(app: {
  first_name: string | null;
  last_name: string | null;
  date_of_birth: string | null;
  answers: Record<string, string>;
}): Promise<ApplicantFile[]> {
  if (!app.date_of_birth) return [];
  const [y, m, d] = app.date_of_birth.split("-");
  const folders = await driveList(
    `'${q(liftoffDriveFolderId())}' in parents and mimeType = '${FOLDER}' and name contains '${m}-${d}-${y}' and trashed = false`,
  );

  const want = normName(app.first_name ?? "", app.last_name ?? "");
  const last = normName("", app.last_name ?? "");
  const matched = folders.filter((f) => {
    const parsed = parseDriveFolderTitle(f.name);
    if (!parsed || parsed.dob !== app.date_of_birth) return false;
    const got = parsed.name.toLowerCase().replace(/[^a-z]/g, "");
    // Exact name, or (same DOB and) the last name appears — covers a
    // shortened first name or a middle name typed into one field.
    return got === want || (last.length >= 2 && got.includes(last));
  });
  if (matched.length === 0) return [];

  const files = await driveList(
    `(${matched.map((f) => `'${q(f.id)}' in parents`).join(" or ")}) and mimeType != '${FOLDER}' and trashed = false`,
  );

  // Name the files from the form's own upload fields when the names line up.
  const resume = uploadName(Object.entries(app.answers).find(([h]) => /upload your resume/i.test(h))?.[1]);
  const transcript = uploadName(Object.entries(app.answers).find(([h]) => /transcript/i.test(h))?.[1]);
  const kindOf = (name: string): FileKind => {
    const n = name.trim().toLowerCase();
    if (resume && n === resume) return "resume";
    if (transcript && n === transcript) return "transcript";
    if (/transcript/.test(n)) return "transcript";
    if (/resume|résumé|\bcv\b/.test(n)) return "resume";
    return "file";
  };
  const order: Record<FileKind, number> = { resume: 0, transcript: 1, file: 2 };
  return files
    .map((f) => ({ ...f, kind: kindOf(f.name) }))
    .sort((a, b) => order[a.kind] - order[b.kind] || a.name.localeCompare(b.name));
}

/**
 * The file, but only if it sits in a submission folder directly inside the
 * LiftOff folder. The viewer route takes a file id from the URL, and the
 * service account may one day be shared other things — this keeps the route
 * from becoming a way to open any file it can see.
 */
export async function getLiftoffFile(fileId: string): Promise<DriveFile | null> {
  if (!/^[A-Za-z0-9_-]{10,}$/.test(fileId)) return null;
  const file = await driveGet(fileId);
  if (file.mimeType === FOLDER) return null;
  for (const parentId of file.parents ?? []) {
    const parent = await driveGet(parentId);
    if (parent.parents?.includes(liftoffDriveFolderId())) return file;
  }
  return null;
}
