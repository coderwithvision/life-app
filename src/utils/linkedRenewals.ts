/**
 * Insurance, PUC and roadside assistance of a vehicle live in Renewals (one renewal per vehicle and kind), so the
 * Renewals tab and the Vehicle tab show the very same record. This file is the pure part: it builds and edits that
 * renewal's data. Nothing here touches the database.
 */
import type { Renewal, RenewalCustomField, RenewalHistoryInstance, Vehicle } from '../types';

export type LinkedKind = 'insurance' | 'pollution' | 'roadside';
export const LINKED_PREFIX = 'veh_';
export const LINKED_KINDS: LinkedKind[] = ['insurance', 'pollution', 'roadside'];

export const linkedRenewalId = (vehicleId: string, kind: LinkedKind) => `${LINKED_PREFIX}${vehicleId}_${kind}`;
export const isLinkedRenewal = (r: { id: string; vehicleId?: string }) => !!r.vehicleId || r.id.startsWith(LINKED_PREFIX);

export const KIND_META: Record<LinkedKind, { label: string; category: string; short: string }> = {
  insurance: { label: 'Insurance', category: 'insurance', short: 'Insurance' },
  pollution: { label: 'Pollution check (PUC)', category: 'Vehicle PUC', short: 'PUC' },
  roadside: { label: 'Roadside assistance', category: 'Roadside assistance', short: 'Roadside' },
};

/** One payment / renewal as the person thinks of it. */
export interface LinkedEntry {
  id: string;
  /** yyyy-MM-dd the renewal was bought / the test was done */
  date: string;
  /** yyyy-MM-dd valid up to */
  expiry: string;
  cost: number;
  notes?: string;
  issuer?: string;
  number?: string;
  start?: string;
  extra?: RenewalCustomField[];
}

export function addOneYear(day: string): string {
  const [y, m, d] = day.split('-').map(Number);
  if (!y) return '';
  const dt = new Date(y + 1, (m || 1) - 1, d || 1);
  return `${dt.getFullYear()}-${String(dt.getMonth() + 1).padStart(2, '0')}-${String(dt.getDate()).padStart(2, '0')}`;
}

const entryOf = (h: RenewalHistoryInstance): LinkedEntry => ({
  id: h.id, date: h.renewalDate, expiry: h.newExpiryDate, cost: h.renewalCost || 0, notes: h.renewalNotes, number: h.newDocumentNumber, start: h.newIssueDate,
});

/** The entries (newest first) held by a linked renewal. */
export function entriesOf(r: Renewal | undefined): LinkedEntry[] {
  return (r?.renewalHistory || []).map(entryOf).sort((a, b) => (a.date < b.date ? 1 : a.date > b.date ? -1 : 0));
}

function historyFrom(entries: LinkedEntry[], keep: Map<string, RenewalHistoryInstance>): RenewalHistoryInstance[] {
  // oldest -> newest so each entry knows the expiry it replaced
  const asc = entries.slice().sort((a, b) => (a.date < b.date ? -1 : a.date > b.date ? 1 : a.expiry < b.expiry ? -1 : 1));
  const out: RenewalHistoryInstance[] = [];
  let prev = '';
  for (const e of asc) {
    const old = keep.get(e.id);
    out.push({
      ...(old || {}),
      id: e.id,
      renewalDate: e.date,
      previousExpiryDate: prev,
      newExpiryDate: e.expiry,
      newIssueDate: e.start ?? old?.newIssueDate ?? '',
      newDocumentNumber: e.number ?? old?.newDocumentNumber ?? '',
      renewalCost: e.cost,
      renewalNotes: e.notes ?? old?.renewalNotes ?? '',
      archivedAt: old?.archivedAt || `${e.date}T00:00:00.000Z`,
    });
    prev = e.expiry;
  }
  return out.reverse();
}

/**
 * The renewal's data after adding (and/or removing) entries. `existing` keeps its documents/images; only the
 * fields owned by the vehicle link are rewritten.
 */
export function buildLinked(
  vehicle: Pick<Vehicle, 'id' | 'vehicleName' | 'ownerName'>,
  kind: LinkedKind,
  existing: Renewal | undefined,
  add: LinkedEntry[],
  removeIds: string[] = [],
): Omit<Renewal, 'id' | 'createdAt' | 'userId'> {
  const keep = new Map<string, RenewalHistoryInstance>((existing?.renewalHistory || []).map((h) => [h.id, h]));
  const byId = new Map<string, LinkedEntry>();
  for (const e of entriesOf(existing)) byId.set(e.id, e);
  for (const e of add) byId.set(e.id, { ...byId.get(e.id), ...e });
  for (const id of removeIds) byId.delete(id);
  const all = [...byId.values()];
  const history = historyFrom(all, keep);
  const newest = history[0];
  const newestEntry = newest ? all.find((e) => e.id === newest.id) : undefined;
  const meta = KIND_META[kind];
  return {
    ...(existing ? { ...existing } : {}),
    title: existing?.title || `${vehicle.vehicleName} · ${meta.short}`,
    category: existing?.category || meta.category,
    issuer: newestEntry?.issuer || existing?.issuer || '',
    holderName: existing?.holderName || vehicle.ownerName || '',
    documentNumber: newestEntry?.number || existing?.documentNumber || '',
    expiryDate: newest?.newExpiryDate || existing?.expiryDate || '',
    issueDate: newestEntry?.start || newest?.renewalDate || existing?.issueDate || '',
    customFields: newestEntry?.extra && newestEntry.extra.length ? newestEntry.extra : existing?.customFields || [],
    notes: existing?.notes || '',
    vehicleId: vehicle.id,
    vehicleKind: kind,
    renewalHistory: history,
    lastRenewedAt: newest?.renewalDate || existing?.lastRenewedAt || '',
    renewalCount: history.length,
  } as Omit<Renewal, 'id' | 'createdAt' | 'userId'>;
}

export const linkedFor = (renewals: Renewal[], vehicleId: string, kind: LinkedKind): Renewal | undefined =>
  renewals.find((r) => r.vehicleId === vehicleId && r.vehicleKind === kind) || renewals.find((r) => r.id === linkedRenewalId(vehicleId, kind));
