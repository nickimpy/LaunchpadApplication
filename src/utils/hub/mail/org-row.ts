/**
 * Hub organization + contacts -> the sheet-shaped row the merge rules were written for (champion, Contact 1 to 5, More Contacts).
 * Keeps one definition of "who gets the email" (merge.ts) instead of re-implementing it against the new tables.
 * Contacts that are inactive, marked do-not-contact, bounced, or have no email are left out of the row.
 */
import type { Row } from './merge.ts';

export type HubContact = {
  name: string | null; greeting: string | null; role: string | null; email: string | null;
  is_champion: boolean; position: number; is_active: boolean; do_not_contact: boolean; bounced_at: string | null;
};
export type HubOrg = { name: string; status: string; legacy_next_step: string | null; legacy_verify: string | null };

export function usableContacts(contacts: HubContact[]): HubContact[] {
  return contacts.filter((c) => c.is_active && c.email && !c.do_not_contact && !c.bounced_at).sort((a, b) => a.position - b.position);
}

export function orgToRow(org: HubOrg, contacts: HubContact[]): Row {
  const usable = usableContacts(contacts);
  const champion = usable.find((c) => c.is_champion);
  const rest = usable.filter((c) => c !== champion);
  const row: Row = { Organization: org.name, Status: org.status, 'Next Step': org.legacy_next_step ?? '', Verify: org.legacy_verify ?? '' };
  if (champion) {
    row['Launchpad Champion'] = champion.name ?? '';
    row['Champion Greeting'] = champion.greeting ?? '';
    row['Champion Email'] = champion.email ?? '';
  }
  rest.slice(0, 5).forEach((c, i) => {
    row[`Contact ${i + 1} Name`] = c.name ?? '';
    row[`Contact ${i + 1} Greeting`] = c.greeting ?? '';
    row[`Contact ${i + 1} Role`] = c.role ?? '';
    row[`Contact ${i + 1} Email`] = c.email ?? '';
  });
  if (rest.length > 5) row['More Contacts'] = rest.slice(5).map((c) => `${c.name ?? ''} <${c.email}>`.trim()).join('; ');
  return row;
}
