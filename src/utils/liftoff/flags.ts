// Review flags for a LiftOff application: things staff should look at before
// moving someone forward. Pure, so the list and the profile agree and it can
// be checked in a script. A flag never changes status or hides anyone.

import { ageOn, todayIso } from "@/utils/age";
import { formatDate } from "@/utils/dates";
import type { LiftoffRules } from "@/utils/liftoff/options";

export type LiftoffFlagKind = "age" | "advanced_degree" | "location";

export type LiftoffFlag = { kind: LiftoffFlagKind; label: string; detail: string };

export const FLAG_LABELS: Record<LiftoffFlagKind, string> = {
  age: "Age",
  advanced_degree: "Advanced degree",
  location: "Lives outside Philly area",
};

type Flaggable = {
  date_of_birth: string | null;
  education: string | null;
  city: string | null;
  state: string | null;
  zip: string | null;
};

export function liftoffFlags(app: Flaggable, rules: LiftoffRules): LiftoffFlag[] {
  const flags: LiftoffFlag[] = [];

  const asOf = rules.ageAsOf || todayIso();
  // Noon UTC: a bare date parses as UTC midnight, which is the previous day in Philly.
  const asOfLabel = rules.ageAsOf
    ? `on ${formatDate(`${rules.ageAsOf}T12:00:00Z`)} (program start)`
    : "today";
  const age = app.date_of_birth ? ageOn(app.date_of_birth, asOf) : null;
  if (age === null) {
    flags.push({ kind: "age", label: "Age unknown", detail: "No readable date of birth." });
  } else if (age < rules.minAge || age > rules.maxAge) {
    flags.push({
      kind: "age",
      label: `Age ${age}`,
      detail: `${age} ${asOfLabel} — outside ${rules.minAge}–${rules.maxAge}.`,
    });
  }

  if (/advanced degree|master|ph\.?d|doctor/i.test(app.education ?? "")) {
    flags.push({
      kind: "advanced_degree",
      label: "Advanced degree",
      detail: `Highest education: “${app.education}”.`,
    });
  }

  const where = [app.city, app.state, app.zip].filter(Boolean).join(", ") || "no address";
  const prefix = /^\d{5}$/.test(app.zip ?? "") ? app.zip!.slice(0, 3) : null;
  if (!prefix) {
    flags.push({
      kind: "location",
      label: "No usable zip",
      detail: `Couldn't read a 5-digit zip code (${where}).`,
    });
  } else if (!rules.localZipPrefixes.includes(prefix)) {
    flags.push({ kind: "location", label: "Outside Philly area", detail: `Lives in ${where}.` });
  }

  return flags;
}

/** Age as a number for the list column (null when unknown). */
export function liftoffAge(dob: string | null, rules: LiftoffRules): number | null {
  return dob ? ageOn(dob, rules.ageAsOf || todayIso()) : null;
}
