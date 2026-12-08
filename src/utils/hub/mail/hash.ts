/**
 * Template content hash for the test gate. Server only (uses node:crypto), so it is split from merge.ts, which also runs in the browser.
 * Covers everything a recipient or a rule can see: any edit means test again.
 */
import { createHash } from 'node:crypto';

export type TemplateForHash = { subject: string; body: string; attachments?: string[] | string; notes?: string };

export function templateHash(tpl: TemplateForHash, signature: string): string {
  const parts = [
    tpl.subject ?? '',
    tpl.body ?? '',
    Array.isArray(tpl.attachments) ? tpl.attachments.join(',') : String(tpl.attachments ?? ''),
    tpl.notes ?? '',
    signature ?? '',
  ];
  return createHash('sha256').update(parts.join('\u0000')).digest('hex');
}

