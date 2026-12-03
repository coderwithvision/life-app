/**
 * Auto-delete rule for archived renewal images/PDFs.
 *
 * Each time a document is renewed, the older copy is archived in `renewalHistory` (with its heavy
 * base64 images/PDF). Those archived scans are removed once they are older than
 *     5 x the renewal cycle of that document
 * where the cycle is how long that renewal extended the validity (previous expiry -> new expiry).
 *   monthly policy  -> archived scans deleted after 5 months
 *   yearly policy   -> after 5 years
 *   5-year licence  -> after 25 years
 * The text details (dates, numbers, cost, notes, file names) are always kept. The CURRENT document
 * images (front/back/PDF on the renewal itself) are never touched.
 */
import type { Renewal, RenewalHistoryInstance } from '../types';

export const RETENTION_MULTIPLIER = 5;
const DAY_MS = 24 * 60 * 60 * 1000;
const FALLBACK_CYCLE_DAYS = 365;

const MEDIA_FIELDS = [
  'frontImageUrl',
  'backImageUrl',
  'pdfUrl',
  'previousFrontImageUrl',
  'previousBackImageUrl',
  'previousPdfUrl',
] as const;

function daysBetween(from?: string, to?: string): number | null {
  if (!from || !to) return null;
  const a = Date.parse(from);
  const b = Date.parse(to);
  if (Number.isNaN(a) || Number.isNaN(b)) return null;
  const days = Math.round((b - a) / DAY_MS);
  return days > 0 ? days : null;
}

/** Length in days of the renewal cycle this history entry belongs to. */
export function renewalCycleDays(
  entry: RenewalHistoryInstance,
  renewal: Pick<Renewal, 'issueDate' | 'expiryDate'>,
): number {
  return (
    daysBetween(entry.previousExpiryDate, entry.newExpiryDate) ??
    daysBetween(renewal.issueDate, renewal.expiryDate) ??
    FALLBACK_CYCLE_DAYS
  );
}

export function hasArchivedMedia(entry: RenewalHistoryInstance): boolean {
  const record = entry as unknown as Record<string, unknown>;
  return MEDIA_FIELDS.some((field) => typeof record[field] === 'string' && (record[field] as string).length > 0);
}

export function isArchiveExpired(
  entry: RenewalHistoryInstance,
  renewal: Pick<Renewal, 'issueDate' | 'expiryDate'>,
  now: number = Date.now(),
): boolean {
  const archivedAt = Date.parse(entry.archivedAt || entry.renewalDate);
  if (Number.isNaN(archivedAt)) return false; // unknown age: never delete
  const keepMs = RETENTION_MULTIPLIER * renewalCycleDays(entry, renewal) * DAY_MS;
  return now - archivedAt > keepMs;
}

/**
 * Returns the history with expired entries' images/PDFs removed.
 * `changed` is false when there was nothing to delete (so no database write is needed).
 */
export function purgeExpiredArchiveMedia(
  renewal: Pick<Renewal, 'issueDate' | 'expiryDate' | 'renewalHistory'>,
  now: number = Date.now(),
): { history: RenewalHistoryInstance[]; changed: boolean } {
  const history = Array.isArray(renewal.renewalHistory) ? renewal.renewalHistory : [];
  let changed = false;

  const next = history.map((entry) => {
    if (!hasArchivedMedia(entry) || !isArchiveExpired(entry, renewal, now)) return entry;
    const cleaned: Record<string, unknown> = { ...entry };
    for (const field of MEDIA_FIELDS) delete cleaned[field];
    cleaned.imagesPurgedAt = new Date(now).toISOString();
    changed = true;
    return cleaned as unknown as RenewalHistoryInstance;
  });

  return { history: next, changed };
}
