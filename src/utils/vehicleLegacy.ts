/**
 * Turns an entry of the old per-type collections (and the shape the importers still produce) into the new model.
 * Pure: used by the one-time migration and by the two importers.
 */
import type { VehicleRecord, VehicleRecordKind } from '../types';
import type { LinkedEntry, LinkedKind } from './linkedRenewals';
import { parseStamp, dayKey } from './vehicleDates';

export const LEGACY_COLLECTIONS = [
  'vehicle_fuel_logs', 'vehicle_service_logs', 'vehicle_bodyshop_logs', 'vehicle_tyre_logs', 'vehicle_parking_logs',
  'vehicle_accessory_logs', 'vehicle_insurance_logs', 'vehicle_pollution_logs', 'vehicle_roadside_logs',
] as const;

const KIND: Record<string, VehicleRecordKind> = {
  vehicle_fuel_logs: 'fuel', vehicle_service_logs: 'service', vehicle_bodyshop_logs: 'bodyshop',
  vehicle_tyre_logs: 'tyre', vehicle_parking_logs: 'parking', vehicle_accessory_logs: 'accessory',
};
const LINKED: Record<string, LinkedKind> = {
  vehicle_insurance_logs: 'insurance', vehicle_pollution_logs: 'pollution', vehicle_roadside_logs: 'roadside',
};

const num = (v: unknown) => { const n = Number(v); return isFinite(n) ? n : 0; };
const GPS = /^-?\d+(\.\d+)?,\s*-?\d+(\.\d+)?$/;

export function shortHash(s: string): string {
  let h = 5381;
  for (let i = 0; i < s.length; i++) h = ((h << 5) + h + s.charCodeAt(i)) | 0;
  return (h >>> 0).toString(36);
}

const isoOf = (...c: unknown[]): string => {
  for (const x of c) { const d = parseStamp(x); if (d) return d.toISOString(); }
  return new Date(0).toISOString();
};

export function legacyToRecord(collection: string, oldId: string, d: any): { id: string; data: Omit<VehicleRecord, 'id' | 'userId'> & { createdAt?: any } } | null {
  const kind = KIND[collection];
  if (!kind || !d?.vehicleId) return null;
  const base: any = { vehicleId: d.vehicleId, kind, at: isoOf(d.logTimestamp, d.refuelDate, d.purchaseDate), createdAt: d.createdAt };
  if (d.importKey) base.importKey = d.importKey;
  const odo = num(d.odometerReading);
  if (kind === 'fuel') {
    const quantity = num(d.quantity) || num(d.liters);
    Object.assign(base, {
      amount: num(d.totalAmount) || num(d.totalCost) || num(d.pricePerLiter) * quantity,
      odometer: odo || undefined, quantity, pricePerLiter: num(d.pricePerLiter) || undefined, density: num(d.density) || undefined,
      fullTank: d.fullTank === false ? false : true,
      kmlStored: num(d.calcAvgKml) || num(d.avgKml) || undefined,
    });
    if (typeof d.location === 'string' && GPS.test(d.location.trim())) base.place = d.location.trim();
  } else if (kind === 'service' || kind === 'bodyshop') {
    Object.assign(base, { amount: num(d.price), odometer: odo || undefined, remarks: d.remarks || '' });
    if (typeof d.location === 'string' && GPS.test(d.location.trim())) base.place = d.location.trim();
  } else if (kind === 'tyre') {
    Object.assign(base, { amount: num(d.pricePaid), psi: num(d.tyrePressurePsi) || undefined });
  } else if (kind === 'parking') {
    Object.assign(base, { amount: num(d.pricePaid) });
    if (typeof d.location === 'string' && d.location.trim()) base.place = d.location.trim();
  } else if (kind === 'accessory') {
    Object.assign(base, { amount: num(d.price), description: d.description || '', source: d.source || '' });
  }
  return { id: `${kind}_${oldId}`, data: base };
}

export function legacyToLinked(collection: string, oldId: string, d: any): { vehicleId: string; kind: LinkedKind; entry: LinkedEntry } | null {
  const kind = LINKED[collection];
  if (!kind || !d?.vehicleId) return null;
  const id = `legacy-${oldId}`;
  if (kind === 'insurance') {
    return { vehicleId: d.vehicleId, kind, entry: {
      id, date: dayKey(d.renewalDate) || dayKey(d.createdAt), expiry: dayKey(d.validUptoDate), cost: num(d.price),
      notes: d.remarks || '', issuer: d.insuranceCompany || '',
    } };
  }
  if (kind === 'pollution') {
    return { vehicleId: d.vehicleId, kind, entry: {
      id, date: dayKey(d.testDate), expiry: dayKey(d.expiryDate), cost: num(d.cost), notes: d.notes || '',
      issuer: d.testingStation || '', number: d.certificateNumber || '',
    } };
  }
  return { vehicleId: d.vehicleId, kind, entry: {
    id, date: dayKey(d.startDate), expiry: dayKey(d.expiryDate), cost: num(d.cost), notes: d.notes || '',
    issuer: d.provider || '', start: dayKey(d.startDate),
    extra: [
      ...(d.planName ? [{ key: 'Plan', value: String(d.planName) }] : []),
      ...(d.contactNumber ? [{ key: 'Helpline', value: String(d.contactNumber) }] : []),
    ],
  } };
}
