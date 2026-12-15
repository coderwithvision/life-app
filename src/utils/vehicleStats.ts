/**
 * Everything the Vehicle screen shows that can be worked out from the entries.
 * Pure functions (no React, no Firebase): nothing here is stored, so it can never go out of step.
 */
import type { Vehicle, VehicleRecord } from '../types';
import { parseStamp, stampMs } from './vehicleDates';

const DAY = 86400000;
const num = (v: unknown): number => (typeof v === 'number' && isFinite(v) ? v : 0);

/** Registration validity from the RC. Older vehicles kept it in insuranceExpiryDate (the old "Vehicle Life" box). */
export function vehicleLife(v: Pick<Vehicle, 'vehicleLifeDate' | 'insuranceExpiryDate'>, insuranceUpto?: string): string {
  if (v.vehicleLifeDate) return v.vehicleLifeDate;
  // the old sheet import wrote the insurance expiry there: do not mistake that for the RC date
  if (v.insuranceExpiryDate && v.insuranceExpiryDate !== insuranceUpto) return v.insuranceExpiryDate;
  return '';
}

export function daysLeft(date: string | undefined, now: Date = new Date()): number | null {
  const d = parseStamp(date);
  if (!d) return null;
  const a = new Date(d.getFullYear(), d.getMonth(), d.getDate()).getTime();
  const b = new Date(now.getFullYear(), now.getMonth(), now.getDate()).getTime();
  return Math.round((a - b) / DAY);
}

export const ofKind = (recs: VehicleRecord[], kind: VehicleRecord['kind']) => recs.filter((r) => r.kind === kind);
export const byTime = (recs: VehicleRecord[]) => recs.slice().sort((a, b) => stampMs(a.at) - stampMs(b.at));

/** Highest odometer reading anywhere (never lower than what the vehicle itself says). */
export function currentOdometer(v: Pick<Vehicle, 'odometerReading'> | undefined, recs: VehicleRecord[]): number {
  let m = num(v?.odometerReading);
  for (const r of recs) if (num(r.odometer) > m) m = num(r.odometer);
  return m;
}

// ------------------------------------------------------------------ fuel

export interface FuelRow {
  id: string;
  at: string;
  odometer: number;
  litres: number;
  amount: number;
  /** km since the previous fill-up */
  distance?: number;
  /** km per litre for the stretch this fill-up closed (tank-to-tank method) */
  kml?: number;
  /** money per km for that stretch */
  costPerKm?: number;
  cumDistance: number;
  cumLitres: number;
  cumSpend: number;
  cumAvgKml?: number;
  partial: boolean;
}

export interface FuelSummary {
  rows: FuelRow[];
  avgKml: number | null;
  lastKml: number | null;
  costPerKm: number | null;
  totalLitres: number;
  totalSpend: number;
  fills: number;
  fuelLeftL: number | null;
  rangeLeftKm: number | null;
  /** true when the tank size was guessed from the biggest fill-up */
  capacityGuessed: boolean;
}

export function fuelSummary(v: Pick<Vehicle, 'tankCapacityL' | 'odometerReading'> | undefined, all: VehicleRecord[]): FuelSummary {
  const fills = ofKind(all, 'fuel')
    .filter((f) => num(f.quantity) > 0)
    .sort((a, b) => (num(a.odometer) - num(b.odometer)) || (stampMs(a.at) - stampMs(b.at)));
  const rows: FuelRow[] = [];
  let anchor: number | null = null;
  let segLitres = 0, segCost = 0;
  let firstOdo: number | null = null;
  let cumLitres = 0, cumSpend = 0, totalLitres = 0, totalSpend = 0, doneLitres = 0, doneDistance = 0, doneCost = 0;
  let lastKml: number | null = null;
  let maxFull = 0;
  let sinceAnchorLitres = 0;

  for (const f of fills) {
    const odo = num(f.odometer);
    const litres = num(f.quantity);
    const amount = num(f.amount);
    const full = f.fullTank !== false;
    totalLitres += litres; totalSpend += amount;
    const row: FuelRow = { id: f.id, at: f.at, odometer: odo, litres, amount, cumDistance: 0, cumLitres: 0, cumSpend: 0, partial: !full };
    if (odo > 0 && firstOdo === null) firstOdo = odo;
    else if (firstOdo !== null) { cumLitres += litres; cumSpend += amount; }
    row.cumDistance = firstOdo !== null && odo > 0 ? odo - firstOdo : 0;
    row.cumLitres = cumLitres; row.cumSpend = cumSpend;

    if (odo > 0) {
      if (anchor === null) {
        if (full) { anchor = odo; segLitres = 0; segCost = 0; sinceAnchorLitres = 0; }
      } else {
        segLitres += litres; segCost += amount; sinceAnchorLitres += litres;
        if (full) {
          const dist = odo - anchor;
          row.distance = dist > 0 ? dist : undefined;
          if (dist > 0 && segLitres > 0) {
            row.kml = dist / segLitres;
            row.costPerKm = segCost / dist;
            doneLitres += segLitres; doneDistance += dist; doneCost += segCost;
            lastKml = row.kml;
          }
          anchor = odo; segLitres = 0; segCost = 0; sinceAnchorLitres = 0;
        }
      }
      if (full && litres > maxFull) maxFull = litres;
    }
    if (row.kml === undefined && num(f.kmlStored) > 0) row.kml = num(f.kmlStored);
    row.cumAvgKml = doneLitres > 0 ? doneDistance / doneLitres : undefined;
    rows.push(row);
  }

  const kmls = rows.map((r) => r.kml).filter((x): x is number => !!x && isFinite(x));
  const avgKml = doneLitres > 0 ? doneDistance / doneLitres : kmls.length ? kmls.reduce((a, b) => a + b, 0) / kmls.length : null;
  const costPerKm = doneDistance > 0 ? doneCost / doneDistance : null;

  const cap = num(v?.tankCapacityL) || maxFull;
  let fuelLeftL: number | null = null, rangeLeftKm: number | null = null;
  const cur = currentOdometer(v, all);
  if (anchor !== null && avgKml && cap > 0) {
    const used = Math.max(0, cur - anchor) / avgKml;
    fuelLeftL = Math.max(0, Math.min(cap, cap + sinceAnchorLitres - used));
    rangeLeftKm = fuelLeftL * avgKml;
  }
  return {
    rows: rows.slice().reverse(), avgKml, lastKml: lastKml ?? (kmls.length ? kmls[kmls.length - 1] : null), costPerKm,
    totalLitres, totalSpend, fills: fills.length, fuelLeftL, rangeLeftKm,
    capacityGuessed: !num(v?.tankCapacityL) && cap > 0,
  };
}

// ------------------------------------------------------------------ service

const DEFAULT_INTERVALS: Record<string, { km: number; months: number }> = {
  motorcycle: { km: 4000, months: 6 },
  scooter: { km: 4000, months: 6 },
};
export const serviceInterval = (v: Pick<Vehicle, 'vehicleType' | 'serviceEveryKm' | 'serviceEveryMonths'>) => {
  const d = DEFAULT_INTERVALS[v.vehicleType] || { km: 10000, months: 12 };
  return { km: num(v.serviceEveryKm) || d.km, months: num(v.serviceEveryMonths) || d.months };
};

/** Average km driven per day over the entries that carry an odometer reading. */
export function kmPerDay(recs: VehicleRecord[]): number | null {
  const pts = recs.filter((r) => num(r.odometer) > 0).map((r) => ({ t: stampMs(r.at), o: num(r.odometer) })).filter((p) => p.t > 0).sort((a, b) => a.t - b.t);
  if (pts.length < 2) return null;
  const first = pts[0], last = pts[pts.length - 1];
  const days = (last.t - first.t) / DAY;
  if (days < 7 || last.o <= first.o) return null;
  return (last.o - first.o) / days;
}

export interface ServiceStatus {
  lastAt: string | null;
  lastOdometer: number | null;
  kmSince: number | null;
  kmLeft: number | null;
  dueOdometer: number | null;
  dueDate: string | null; // yyyy-MM-dd, the earlier of "by date" and "by km at the usual pace"
  daysLeft: number | null;
  overdue: boolean;
  intervalKm: number;
  intervalMonths: number;
}

export function serviceStatus(v: Vehicle, all: VehicleRecord[], now: Date = new Date()): ServiceStatus {
  const { km, months } = serviceInterval(v);
  const services = byTime(ofKind(all, 'service'));
  const last = services[services.length - 1];
  const cur = currentOdometer(v, all);
  const out: ServiceStatus = { lastAt: last?.at ?? null, lastOdometer: null, kmSince: null, kmLeft: null, dueOdometer: null, dueDate: null, daysLeft: null, overdue: false, intervalKm: km, intervalMonths: months };
  if (!last) return out;
  const lastOdo = num(last.odometer) || null;
  out.lastOdometer = lastOdo;
  let dueMs: number | null = null;
  const lastDate = parseStamp(last.at);
  if (lastDate) { const d = new Date(lastDate); d.setMonth(d.getMonth() + months); dueMs = d.getTime(); }
  if (lastOdo) {
    out.kmSince = Math.max(0, cur - lastOdo);
    out.dueOdometer = lastOdo + km;
    out.kmLeft = lastOdo + km - cur;
    const pace = kmPerDay(all);
    if (pace && out.kmLeft > 0) {
      const byKm = now.getTime() + (out.kmLeft / pace) * DAY;
      dueMs = dueMs === null ? byKm : Math.min(dueMs, byKm);
    } else if (out.kmLeft <= 0) dueMs = now.getTime();
  }
  if (dueMs !== null) {
    const d = new Date(dueMs);
    out.dueDate = `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
    out.daysLeft = daysLeft(out.dueDate, now);
    out.overdue = (out.daysLeft ?? 1) < 0 || (out.kmLeft !== null && out.kmLeft < 0);
  }
  return out;
}

// ------------------------------------------------------------------ cost

export interface CostLine { at: string; amount: number; kind: string }

export interface CostSummary {
  total: number;
  byKind: Record<string, number>;
  byYear: { year: number; total: number }[];
  thisYear: number;
  perMonth: number | null;
  perKm: number | null;
  trackedKm: number;
  months: number;
}

/** Records plus renewal payments (insurance, PUC, roadside) -> ownership cost. */
export function costSummary(v: Pick<Vehicle, 'odometerReading'>, recs: VehicleRecord[], extra: CostLine[], now: Date = new Date()): CostSummary {
  const lines: CostLine[] = [...recs.map((r) => ({ at: r.at, amount: num(r.amount), kind: r.kind })), ...extra];
  const byKind: Record<string, number> = {};
  const years = new Map<number, number>();
  let total = 0, first = Infinity;
  for (const l of lines) {
    const a = num(l.amount);
    if (a <= 0) continue;
    total += a;
    byKind[l.kind] = (byKind[l.kind] || 0) + a;
    const d = parseStamp(l.at);
    if (d) { years.set(d.getFullYear(), (years.get(d.getFullYear()) || 0) + a); first = Math.min(first, d.getTime()); }
  }
  const odos = recs.map((r) => num(r.odometer)).filter((o) => o > 0);
  const trackedKm = odos.length >= 2 ? Math.max(...odos) - Math.min(...odos) : 0;
  const months = isFinite(first) ? Math.max(1, (now.getTime() - first) / (DAY * 30.4375)) : 0;
  return {
    total, byKind,
    byYear: [...years.entries()].sort((a, b) => b[0] - a[0]).map(([year, t]) => ({ year, total: t })),
    thisYear: years.get(now.getFullYear()) || 0,
    perMonth: months > 0 && total > 0 ? total / months : null,
    perKm: trackedKm > 0 && total > 0 ? total / trackedKm : null,
    trackedKm, months,
  };
}

// ------------------------------------------------------------------ tyres, parking, links

export interface TyreTrend { latest: number; previous: number | null; delta: number | null; direction: 'up' | 'down' | 'flat'; series: number[]; average: number }

export function tyreTrend(all: VehicleRecord[]): TyreTrend | null {
  const t = byTime(ofKind(all, 'tyre')).filter((r) => num(r.psi) > 0);
  if (!t.length) return null;
  const series = t.slice(-8).map((r) => num(r.psi));
  const latest = series[series.length - 1];
  const previous = series.length > 1 ? series[series.length - 2] : null;
  const delta = previous === null ? null : Math.round((latest - previous) * 10) / 10;
  return {
    latest, previous, delta,
    direction: delta === null || Math.abs(delta) < 0.5 ? 'flat' : delta > 0 ? 'up' : 'down',
    series, average: t.reduce((a, r) => a + num(r.psi), 0) / t.length,
  };
}

export const parkingHours = (r: Pick<VehicleRecord, 'days' | 'hours'>): number => num(r.days) * 24 + num(r.hours);

export function parkingLabel(r: Pick<VehicleRecord, 'days' | 'hours'>): string {
  const d = num(r.days), h = num(r.hours);
  if (!d && !h) return '–';
  return [d ? `${d} day${d === 1 ? '' : 's'}` : '', h ? `${h} hour${h === 1 ? '' : 's'}` : ''].filter(Boolean).join(' ');
}

export function pearson(xs: number[], ys: number[]): number | null {
  const n = Math.min(xs.length, ys.length);
  if (n < 3) return null;
  const mx = xs.reduce((a, b) => a + b, 0) / n, my = ys.reduce((a, b) => a + b, 0) / n;
  let sxy = 0, sxx = 0, syy = 0;
  for (let i = 0; i < n; i++) { const dx = xs[i] - mx, dy = ys[i] - my; sxy += dx * dy; sxx += dx * dx; syy += dy * dy; }
  if (sxx === 0 || syy === 0) return null;
  return sxy / Math.sqrt(sxx * syy);
}

export interface MileageLink { factor: string; r: number; n: number }

/** How mileage moves with fuel density and with the last tyre pressure before each fill-up. Needs a few data points. */
export function mileageLinks(all: VehicleRecord[], fuel: FuelSummary): MileageLink[] {
  const byId = new Map(all.map((r) => [r.id, r] as const));
  const tyres = byTime(ofKind(all, 'tyre')).filter((r) => num(r.psi) > 0);
  const dx: number[] = [], dy: number[] = [], px: number[] = [], py: number[] = [], cx: number[] = [], cy: number[] = [];
  for (const row of fuel.rows) {
    if (!row.kml) continue;
    const rec = byId.get(row.id);
    if (!rec) continue;
    if (num(rec.density) > 0) { dx.push(num(rec.density)); dy.push(row.kml); }
    const t = stampMs(rec.at);
    const before = tyres.filter((x) => stampMs(x.at) <= t);
    if (before.length) { px.push(num(before[before.length - 1].psi)); py.push(row.kml); }
    if (num(rec.pricePerLiter) > 0) { cx.push(num(rec.pricePerLiter)); cy.push(row.kml); }
  }
  const out: MileageLink[] = [];
  const add = (factor: string, xs: number[], ys: number[]) => {
    if (xs.length < 5) return;
    const r = pearson(xs, ys);
    if (r !== null) out.push({ factor, r: Math.round(r * 100) / 100, n: xs.length });
  };
  add('Fuel density', dx, dy);
  add('Tyre pressure', px, py);
  add('Fuel price', cx, cy);
  return out;
}


// ------------------------------------------------------------------ cost pie

export interface PieSlice { kind: string; value: number; share: number }

/** Splits the cost of ownership by kind, biggest first. Slices under 1% are folded into one "other" slice. */
export function costPie(byKind: Record<string, number>): PieSlice[] {
  const items = Object.entries(byKind).filter(([, v]) => v > 0).sort((a, b) => b[1] - a[1]);
  const total = items.reduce((a, [, v]) => a + v, 0);
  if (total <= 0) return [];
  const out: PieSlice[] = [];
  let rest = 0;
  for (const [kind, value] of items) {
    if (value / total < 0.01 && out.length >= 1) rest += value;
    else out.push({ kind, value, share: value / total });
  }
  if (rest > 0) out.push({ kind: 'other', value: rest, share: rest / total });
  return out;
}
