/**
 * Pure logic for moving data out of the old AppSheet / Google Sheet vehicle workbook
 * ("FuelEconomy", "ServiceCost", "InsuranceCost", ... tabs) into this app's vehicle collections.
 * No React, no Firebase: the modal reads the file and writes the result of buildPlan().
 */

export type Cell = string | number | boolean | Date | null | undefined;
export type SheetRow = Record<string, Cell>;

export interface ParsedDate {
  /** yyyy-MM-dd */
  date: string;
  /** HH:mm:ss */
  time: string;
  /** yyyy-MM-dd HH:mm:ss */
  ts: string;
  /** true when the source had a time of day */
  hasTime: boolean;
}

const MONTHS: Record<string, number> = {
  jan: 1, january: 1, feb: 2, february: 2, mar: 3, march: 3, apr: 4, april: 4, may: 5, jun: 6, june: 6,
  jul: 7, july: 7, aug: 8, august: 8, sep: 9, sept: 9, september: 9, oct: 10, october: 10,
  nov: 11, november: 11, dec: 12, december: 12,
};

const p2 = (n: number) => String(n).padStart(2, '0');

function build(y: number, m: number, d: number, hh = 0, mm = 0, ss = 0, hasTime = false): ParsedDate | null {
  if (!(y >= 1990 && y <= 2100) || !(m >= 1 && m <= 12) || !(d >= 1 && d <= 31)) return null;
  const check = new Date(y, m - 1, d);
  if (check.getMonth() !== m - 1) return null; // e.g. 31 Feb
  const date = `${y}-${p2(m)}-${p2(d)}`;
  const time = `${p2(hh)}:${p2(mm)}:${p2(ss)}`;
  return { date, time, ts: `${date} ${time}`, hasTime };
}

/** Day-first dates as AppSheet wrote them, plus real Date cells and ISO strings. */
export function parseSheetDate(v: Cell): ParsedDate | null {
  if (v === null || v === undefined || v === '') return null;
  if (v instanceof Date) {
    if (isNaN(v.getTime())) return null;
    // SheetJS can land a few seconds before the real minute: round to the nearest minute.
    const r = new Date(Math.round(v.getTime() / 60000) * 60000);
    const hasTime = r.getHours() !== 0 || r.getMinutes() !== 0;
    return build(r.getFullYear(), r.getMonth() + 1, r.getDate(), r.getHours(), r.getMinutes(), 0, hasTime);
  }
  const s = String(v).trim();
  if (!s) return null;

  // dd/MM/yyyy [HH:mm[:ss]]  (also dd-MM-yyyy, dd.MM.yyyy)
  let m = /^(\d{1,2})[/.-](\d{1,2})[/.-](\d{4})(?:[ T,]+(\d{1,2}):(\d{2})(?::(\d{2}))?)?/.exec(s);
  if (m) return build(+m[3], +m[2], +m[1], +(m[4] || 0), +(m[5] || 0), +(m[6] || 0), m[4] !== undefined);

  // yyyy-MM-dd [HH:mm[:ss]]
  m = /^(\d{4})-(\d{2})-(\d{2})(?:[ T](\d{1,2}):(\d{2})(?::(\d{2}))?)?/.exec(s);
  if (m) return build(+m[1], +m[2], +m[3], +(m[4] || 0), +(m[5] || 0), +(m[6] || 0), m[4] !== undefined);

  // 22 March 2022
  m = /^(\d{1,2})\s+([A-Za-z]+)\s+(\d{4})$/.exec(s);
  if (m && MONTHS[m[2].toLowerCase()]) return build(+m[3], MONTHS[m[2].toLowerCase()], +m[1]);

  return null;
}

/** Leading number of a cell: "2000 (6months)" -> 2000, "1,234.5" -> 1234.5, "" -> 0 */
export function parseSheetNumber(v: Cell): number {
  if (typeof v === 'number') return isFinite(v) ? v : 0;
  if (v === null || v === undefined || v instanceof Date) return 0;
  const m = /-?\d[\d,]*\.?\d*|-?\.\d+/.exec(String(v));
  if (!m) return 0;
  const n = parseFloat(m[0].replace(/,/g, ''));
  return isFinite(n) ? n : 0;
}

const norm = (s: string) => s.toLowerCase().replace(/[^a-z0-9]+/g, '');

/** Header-insensitive cell getter: pick(row, 'Trip Meter Reading (km)', 'odometer') */
export function pick(row: SheetRow, ...names: string[]): Cell {
  const keys = Object.keys(row);
  for (const n of names) {
    const target = norm(n);
    const k = keys.find((x) => norm(x) === target);
    if (k !== undefined && row[k] !== '' && row[k] !== null && row[k] !== undefined) return row[k];
  }
  return '';
}
const text = (v: Cell): string => (v instanceof Date ? '' : String(v ?? '').trim());

export function mapVehicleType(raw: string): 'car' | 'suv' | 'motorcycle' | 'scooter' | 'ev' | 'truck' | 'other' {
  const t = raw.toLowerCase();
  if (t.includes('bike') || t.includes('motor')) return 'motorcycle';
  if (t.includes('scoot')) return 'scooter';
  if (t.includes('suv')) return 'suv';
  if (t.includes('truck')) return 'truck';
  if (t.includes('car')) return 'car';
  return 'other';
}

// ---------------------------------------------------------------- plan types

export interface PlannedVehicle {
  vehicleName: string;
  registrationNumber: string;
  vehicleType: ReturnType<typeof mapVehicleType>;
  fuelType: 'petrol';
  makeYear?: number;
  vinNumber?: string;
  notes: string;
  fuelTankCapacityL?: number;
  purchaseAmount?: number;
}

export interface PlannedLog {
  collection: string;
  /** Vehicle name as written in the sheet; the modal resolves it to a vehicle id. */
  vehicleName: string;
  importKey: string;
  /** Fields without vehicleId / userId / createdAt (the modal adds those). */
  data: Record<string, any>;
}

export interface MigrationPlan {
  vehicles: PlannedVehicle[];
  logs: PlannedLog[];
  /** Latest insurance expiry (yyyy-MM-dd) per vehicle name, to refresh the vehicle record. */
  insuranceExpiry: Record<string, string>;
  /** Highest odometer per vehicle name from fuel entries. */
  maxOdometer: Record<string, number>;
  skipped: { tab: string; row: number; reason: string }[];
  tabsFound: string[];
  tabsIgnored: string[];
}

export const COLLECTIONS = {
  fuel: 'vehicle_fuel_logs',
  service: 'vehicle_service_logs',
  insurance: 'vehicle_insurance_logs',
  roadside: 'vehicle_roadside_logs',
  accessory: 'vehicle_accessory_logs',
  tyre: 'vehicle_tyre_logs',
  parking: 'vehicle_parking_logs',
  pollution: 'vehicle_pollution_logs',
} as const;

const TAB_ALIASES: Record<string, string> = {
  vehiclemaster: 'vehicles',
  fueleconomy: 'fuel',
  servicecost: 'service',
  rtocost: 'rto',
  insurancecost: 'insurance',
  rsacost: 'roadside',
  accessoriescost: 'accessory',
  tyrepressure: 'tyre',
  parking: 'parking',
  pollutioncheck: 'pollution',
};

function keyOf(tab: string, vehicle: string, parts: (string | number)[]): string {
  return `sheet:${tab}:${norm(vehicle)}:${parts.map((p) => String(p)).join('|')}`;
}

// ---------------------------------------------------------------- per-tab mappers

type Ctx = { skipped: MigrationPlan['skipped']; tab: string };
const skip = (c: Ctx, row: number, reason: string) => c.skipped.push({ tab: c.tab, row, reason });

export function mapVehicles(rows: SheetRow[], c: Ctx): PlannedVehicle[] {
  const out: PlannedVehicle[] = [];
  rows.forEach((r, i) => {
    const name = text(pick(r, 'Vehicle Name'));
    if (!name) return skip(c, i + 2, 'no vehicle name');
    const reg = text(pick(r, 'Registration Number'));
    const regDate = parseSheetDate(pick(r, 'Date of Registration'));
    const validUpto = parseSheetDate(pick(r, 'Registration Valid Upto'));
    const tank = parseSheetNumber(pick(r, 'Fuel Tank Capacity (L)'));
    const price = parseSheetNumber(pick(r, 'Purchase Amount'));
    const engine = text(pick(r, 'Engine Number'));
    const bits = [
      engine && `Engine no: ${engine}`,
      price > 0 && `Purchase price: ${price}`,
      tank > 0 && `Tank: ${tank} L`,
      regDate && `Registered: ${regDate.date}`,
      validUpto && `Registration valid upto: ${validUpto.date}`,
      'Imported from AppSheet',
    ].filter(Boolean);
    out.push({
      vehicleName: name,
      registrationNumber: reg || `${name.slice(0, 3).toUpperCase()}-UNKNOWN`,
      vehicleType: mapVehicleType(text(pick(r, 'Vehicle Type'))),
      fuelType: 'petrol',
      makeYear: regDate ? +regDate.date.slice(0, 4) : undefined,
      vinNumber: text(pick(r, 'Chassis Number')) || undefined,
      notes: bits.join(' · '),
      fuelTankCapacityL: tank > 0 ? tank : undefined,
      purchaseAmount: price > 0 ? price : undefined,
    });
  });
  return out;
}

export function mapFuel(rows: SheetRow[], c: Ctx): PlannedLog[] {
  const out: PlannedLog[] = [];
  rows.forEach((r, i) => {
    const vehicle = text(pick(r, 'Vehicle Name'));
    const when = parseSheetDate(pick(r, 'Timestamp', 'Date'));
    const qty = parseSheetNumber(pick(r, 'Quantity (L)'));
    const odo = parseSheetNumber(pick(r, 'Trip Meter Reading (km)'));
    if (!vehicle) return skip(c, i + 2, 'no vehicle name');
    if (!when) return skip(c, i + 2, 'no date');
    if (qty <= 0 && odo <= 0) return skip(c, i + 2, 'no litres or odometer');
    const amount = parseSheetNumber(pick(r, 'Amount (INR)'));
    const loc = text(pick(r, 'Location'));
    const n = (...h: string[]) => parseSheetNumber(pick(r, ...h));
    out.push({
      collection: COLLECTIONS.fuel,
      vehicleName: vehicle,
      importKey: keyOf('fuel', vehicle, [when.ts, odo, qty, amount]),
      data: {
        vehicleName: vehicle,
        entryNo: text(pick(r, 'Entry No')),
        odometerReading: odo,
        avgKml: n('Avg (km/L)'),
        rangeKm: n('Range (km)'),
        density: n('Density (kg/m3)'),
        pricePerLiter: n('Rate (INR/L)'),
        quantity: qty,
        liters: qty,
        totalAmount: amount,
        totalCost: amount,
        distanceKm: n('Distance (km)'),
        calcAvgKml: n('Calc Avg (km/L)'),
        cumulativeDistanceKm: n('Cumulative Distance (km)'),
        cumulativeQuantityL: n('Cumulative Petrol Quantity (L)'),
        cumulativeAverageKml: n('Cumulative Actual Average(km/L)'),
        cumulativeExpenditureInr: n('Cumulative Expenditure (INR)'),
        runningCostPerKm: n('Running Cost Per km'),
        fuelLeftInTank: n('Fuel Left in Tank'),
        mileageLeft: n('Mileage Left'),
        logTimestamp: when.ts,
        refuelDate: when.date,
        location: loc || 'AppSheet import',
        station: loc || 'AppSheet import',
        fullTank: true,
        notes: `Entry ${text(pick(r, 'Entry No')) || 'imported'} (AppSheet)`,
      },
    });
  });
  return out;
}

export function mapService(rows: SheetRow[], c: Ctx, kind: 'service' | 'rto' = 'service'): PlannedLog[] {
  const out: PlannedLog[] = [];
  rows.forEach((r, i) => {
    const vehicle = text(pick(r, 'Vehicle Name'));
    if (!vehicle) return skip(c, i + 2, 'no vehicle name');
    const odoRaw = text(pick(r, 'Trip Meter Reading (km)'));
    const odo = parseSheetNumber(odoRaw);
    let when: ParsedDate | null;
    let price: number;
    let remarks: string;
    let location = '';
    if (kind === 'rto') {
      when = parseSheetDate(pick(r, 'RTO Date'));
      price = parseSheetNumber(pick(r, 'RTO Amount'));
      const upto = parseSheetDate(pick(r, 'RTO Valid Upto'));
      location = text(pick(r, 'RTO Office and Address'));
      remarks = `RTO / road tax${location ? ` — ${location}` : ''}${upto ? ` (valid upto ${upto.date})` : ''}`;
    } else {
      when = parseSheetDate(pick(r, 'Service Date'));
      price = parseSheetNumber(pick(r, 'Service Amount'));
      location = text(pick(r, 'Service Location'));
      const desc = text(pick(r, 'Service Description'));
      const interval = odoRaw && String(odo) !== odoRaw ? `Interval: ${odoRaw}` : '';
      remarks = [desc || 'Service', interval].filter(Boolean).join(' · ');
    }
    if (!when) return skip(c, i + 2, 'no date');
    out.push({
      collection: COLLECTIONS.service,
      vehicleName: vehicle,
      importKey: keyOf(kind, vehicle, [when.ts, odoRaw, price]),
      data: { odometerReading: odo, price, remarks, logTimestamp: when.ts, location },
    });
  });
  return out;
}

export function mapInsurance(rows: SheetRow[], c: Ctx): PlannedLog[] {
  const out: PlannedLog[] = [];
  rows.forEach((r, i) => {
    const vehicle = text(pick(r, 'Vehicle Name'));
    const start = parseSheetDate(pick(r, 'Insurance Date'));
    const upto = parseSheetDate(pick(r, 'Insurance Valid Upto'));
    if (!vehicle) return skip(c, i + 2, 'no vehicle name');
    if (!start) return skip(c, i + 2, 'no insurance date');
    const price = parseSheetNumber(pick(r, 'Insurance Amount'));
    const odo = parseSheetNumber(pick(r, 'Trip Meter Reading (km)'));
    out.push({
      collection: COLLECTIONS.insurance,
      vehicleName: vehicle,
      importKey: keyOf('insurance', vehicle, [start.date, price]),
      data: {
        renewalDate: start.date,
        validUptoDate: upto ? upto.date : '',
        insuranceCompany: text(pick(r, 'Insuring Agency and Address')),
        price,
        remarks: odo > 0 ? `Odometer ${odo} km (AppSheet)` : 'Imported from AppSheet',
      },
    });
  });
  return out;
}

export function mapRoadside(rows: SheetRow[], c: Ctx): PlannedLog[] {
  const out: PlannedLog[] = [];
  rows.forEach((r, i) => {
    const vehicle = text(pick(r, 'Vehicle Name'));
    const start = parseSheetDate(pick(r, 'Purchase Date'));
    const upto = parseSheetDate(pick(r, 'RSA Valid Upto'));
    if (!vehicle) return skip(c, i + 2, 'no vehicle name');
    if (!start) return skip(c, i + 2, 'no purchase date');
    const cost = parseSheetNumber(pick(r, 'RSA Amount'));
    out.push({
      collection: COLLECTIONS.roadside,
      vehicleName: vehicle,
      importKey: keyOf('roadside', vehicle, [start.date, cost]),
      data: {
        provider: text(pick(r, 'RSA Agency and Address')) || 'Roadside assistance',
        planName: 'RSA',
        startDate: start.date,
        expiryDate: upto ? upto.date : '',
        cost,
        contactNumber: '',
        notes: 'Imported from AppSheet',
      },
    });
  });
  return out;
}

export function mapAccessories(rows: SheetRow[], c: Ctx): PlannedLog[] {
  const out: PlannedLog[] = [];
  rows.forEach((r, i) => {
    const vehicle = text(pick(r, 'Vehicle Name'));
    const when = parseSheetDate(pick(r, 'Purchase Date', 'Timestamp'));
    const desc = text(pick(r, 'Accessory Description'));
    if (!vehicle) return skip(c, i + 2, 'no vehicle name');
    if (!when) return skip(c, i + 2, 'no date');
    if (!desc) return skip(c, i + 2, 'no description');
    const price = parseSheetNumber(pick(r, 'Purchase Amount'));
    out.push({
      collection: COLLECTIONS.accessory,
      vehicleName: vehicle,
      importKey: keyOf('accessory', vehicle, [when.date, desc, price]),
      data: { description: desc, price, source: text(pick(r, 'Purchased from')), purchaseDate: when.date },
    });
  });
  return out;
}

export function mapTyre(rows: SheetRow[], c: Ctx): PlannedLog[] {
  const out: PlannedLog[] = [];
  rows.forEach((r, i) => {
    const vehicle = text(pick(r, 'Vehicle Name'));
    const when = parseSheetDate(pick(r, 'Date', 'Timestamp'));
    if (!vehicle) return skip(c, i + 2, 'no vehicle name');
    if (!when) return skip(c, i + 2, 'no date');
    const psi = parseSheetNumber(pick(r, 'Tyre Pressure'));
    const paid = parseSheetNumber(pick(r, 'Charge'));
    out.push({
      collection: COLLECTIONS.tyre,
      vehicleName: vehicle,
      importKey: keyOf('tyre', vehicle, [when.ts, psi, paid]),
      data: { tyrePressurePsi: psi, pricePaid: paid, logTimestamp: when.ts },
    });
  });
  return out;
}

export function mapParking(rows: SheetRow[], c: Ctx): PlannedLog[] {
  const out: PlannedLog[] = [];
  rows.forEach((r, i) => {
    const vehicle = text(pick(r, 'Vehicle Name'));
    const when = parseSheetDate(pick(r, 'Date', 'Timestamp'));
    if (!vehicle) return skip(c, i + 2, 'no vehicle name');
    if (!when) return skip(c, i + 2, 'no date');
    const paid = parseSheetNumber(pick(r, 'Charge'));
    const loc = text(pick(r, 'Location'));
    out.push({
      collection: COLLECTIONS.parking,
      vehicleName: vehicle,
      importKey: keyOf('parking', vehicle, [when.ts, paid, loc]),
      data: { location: loc || 'Parking', pricePaid: paid, logTimestamp: when.ts },
    });
  });
  return out;
}

export function mapPollution(rows: SheetRow[], c: Ctx): PlannedLog[] {
  const out: PlannedLog[] = [];
  rows.forEach((r, i) => {
    const vehicle = text(pick(r, 'Vehicle Name'));
    const test = parseSheetDate(pick(r, 'PUC Date'));
    const upto = parseSheetDate(pick(r, 'PUC Valid Upto'));
    if (!vehicle) return skip(c, i + 2, 'no vehicle name');
    if (!test) return skip(c, i + 2, 'no PUC date');
    const cost = parseSheetNumber(pick(r, 'PUC Amount'));
    out.push({
      collection: COLLECTIONS.pollution,
      vehicleName: vehicle,
      importKey: keyOf('pollution', vehicle, [test.date, cost]),
      data: {
        testDate: test.date,
        expiryDate: upto ? upto.date : '',
        certificateNumber: '',
        testingStation: text(pick(r, 'PUC Location')),
        cost,
        notes: 'Imported from AppSheet',
      },
    });
  });
  return out;
}

// ---------------------------------------------------------------- whole workbook

/** sheets: tab name -> rows (header-keyed objects). Unknown tabs (e.g. PieMaster) are reported, not imported. */
export function buildPlan(sheets: Record<string, SheetRow[]>): MigrationPlan {
  const plan: MigrationPlan = {
    vehicles: [], logs: [], insuranceExpiry: {}, maxOdometer: {}, skipped: [], tabsFound: [], tabsIgnored: [],
  };

  for (const [tabName, rows] of Object.entries(sheets)) {
    const kind = TAB_ALIASES[norm(tabName)];
    if (!kind) { plan.tabsIgnored.push(tabName); continue; }
    plan.tabsFound.push(tabName);
    const c: Ctx = { skipped: plan.skipped, tab: tabName };
    switch (kind) {
      case 'vehicles': plan.vehicles.push(...mapVehicles(rows, c)); break;
      case 'fuel': plan.logs.push(...mapFuel(rows, c)); break;
      case 'service': plan.logs.push(...mapService(rows, c, 'service')); break;
      case 'rto': plan.logs.push(...mapService(rows, c, 'rto')); break;
      case 'insurance': plan.logs.push(...mapInsurance(rows, c)); break;
      case 'roadside': plan.logs.push(...mapRoadside(rows, c)); break;
      case 'accessory': plan.logs.push(...mapAccessories(rows, c)); break;
      case 'tyre': plan.logs.push(...mapTyre(rows, c)); break;
      case 'parking': plan.logs.push(...mapParking(rows, c)); break;
      case 'pollution': plan.logs.push(...mapPollution(rows, c)); break;
    }
  }

  // Exact duplicates inside the file get #2, #3 ... so re-importing the same file is still idempotent.
  const seen = new Map<string, number>();
  for (const l of plan.logs) {
    const n = (seen.get(l.importKey) || 0) + 1;
    seen.set(l.importKey, n);
    if (n > 1) l.importKey = `${l.importKey}#${n}`;
  }

  for (const l of plan.logs) {
    const k = norm(l.vehicleName);
    if (l.collection === COLLECTIONS.fuel) {
      const odo = l.data.odometerReading || 0;
      if (odo > (plan.maxOdometer[k] || 0)) plan.maxOdometer[k] = odo;
    }
    if (l.collection === COLLECTIONS.insurance && l.data.validUptoDate) {
      if (l.data.validUptoDate > (plan.insuranceExpiry[k] || '')) plan.insuranceExpiry[k] = l.data.validUptoDate;
    }
  }
  return plan;
}

/** Find the vehicle a sheet row belongs to among the app's vehicles (by exact name, ignoring case/spaces). */
export function matchVehicleId(
  sheetName: string,
  vehicles: { id: string; vehicleName: string }[],
): string | null {
  const k = norm(sheetName);
  const hit = vehicles.find((v) => norm(v.vehicleName) === k);
  return hit ? hit.id : null;
}

export const normName = norm;
