import React from 'react';
import { Wrench, Fuel, Gauge, Wallet, Sparkles, TrendingDown, TrendingUp, Minus } from 'lucide-react';
import type { Vehicle, VehicleRecord } from '../types';
import type { CostSummary, FuelSummary, MileageLink, ServiceStatus, TyreTrend } from '../utils/vehicleStats';
import { fmtDay } from '../utils/vehicleDates';

const n0 = (n: number) => Math.round(n).toLocaleString();
const n1 = (n: number) => (Math.round(n * 10) / 10).toLocaleString();

function Spark({ values }: { values: number[] }) {
  if (values.length < 2) return null;
  const min = Math.min(...values), max = Math.max(...values);
  const span = max - min || 1;
  const pts = values.map((v, i) => `${(i / (values.length - 1)) * 60},${16 - ((v - min) / span) * 14}`).join(' ');
  return <svg width="60" height="18" viewBox="0 0 60 18" aria-hidden><polyline points={pts} fill="none" stroke="#0ea5e9" strokeWidth="2" strokeLinejoin="round" strokeLinecap="round" /></svg>;
}

const KIND_LABEL: Record<string, string> = { fuel: 'Fuel', service: 'Service', bodyshop: 'Body shop', tyre: 'Tyre', parking: 'Parking', accessory: 'Accessories', insurance: 'Insurance', pollution: 'PUC', roadside: 'Roadside' };

/** Calculated figures. Nothing here is stored: it is all worked out from the entries. */
export function VehicleInsights({ vehicle, sym, fuel, service, cost, tyre, links }: {
  vehicle: Vehicle; sym: string; fuel: FuelSummary; service: ServiceStatus; cost: CostSummary; tyre: TyreTrend | null; links: MileageLink[];
}) {
  const row = 'flex items-start gap-2.5';
  const ico = 'w-7 h-7 rounded-lg flex items-center justify-center shrink-0';
  const kinds = Object.entries(cost.byKind).sort((a, b) => b[1] - a[1]).slice(0, 4);
  return (
    <div className="bg-white rounded-2xl p-3.5 border border-slate-100 shadow-sm space-y-3">
      <h4 className="text-[15px] font-black text-slate-900">At a glance</h4>

      <div className={row}>
        <span className={`${ico} bg-rose-50 text-rose-600`}><Wrench size={15} /></span>
        <div className="min-w-0 text-[13px] leading-snug">
          {service.lastAt ? (<>
            <p className="font-bold text-slate-800">
              {service.kmSince !== null ? `${n0(service.kmSince)} km since the last service` : `Last service ${fmtDay(service.lastAt)}`}
              {service.kmSince !== null && <span className="font-semibold text-slate-400"> · {fmtDay(service.lastAt)}</span>}
            </p>
            <p className={service.overdue ? 'font-bold text-rose-600' : 'text-slate-500'}>
              {service.overdue ? 'Service is due now' : 'Next service'}
              {service.dueOdometer ? ` at ${n0(service.dueOdometer)} km` : ''}
              {service.dueDate ? ` · by ${fmtDay(service.dueDate)}${service.daysLeft !== null && service.daysLeft >= 0 ? ` (${service.daysLeft} days)` : ''}` : ''}
              {service.kmLeft !== null && service.kmLeft > 0 ? ` · ${n0(service.kmLeft)} km to go` : ''}
            </p>
            <p className="text-[11px] text-slate-400">Every {n0(service.intervalKm)} km or {service.intervalMonths} months</p>
          </>) : <p className="text-slate-400">Add a service entry to see when the next one is due.</p>}
        </div>
      </div>

      <div className={row}>
        <span className={`${ico} bg-emerald-50 text-emerald-600`}><Fuel size={15} /></span>
        <div className="min-w-0 text-[13px] leading-snug">
          {fuel.avgKml ? (<>
            <p className="font-bold text-slate-800">
              {fuel.lastKml ? `Last stretch ${n1(fuel.lastKml)} km/L` : ''}{fuel.lastKml ? ' · ' : ''}average {n1(fuel.avgKml)} km/L
            </p>
            <p className="text-slate-500">
              {fuel.costPerKm ? `${sym}${(Math.round(fuel.costPerKm * 100) / 100).toLocaleString()} per km in fuel · ` : ''}{n1(fuel.totalLitres)} L for {sym}{n0(fuel.totalSpend)} over {fuel.fills} fills
            </p>
            {fuel.fuelLeftL !== null && (
              <p className="text-slate-500">About {n1(fuel.fuelLeftL)} L left{fuel.rangeLeftKm ? ` · roughly ${n0(fuel.rangeLeftKm)} km of range` : ''}{fuel.capacityGuessed ? ' (tank size guessed; set it in Edit vehicle)' : ''}</p>
            )}
          </>) : <p className="text-slate-400">Two fill-ups to the top of the tank are needed to work out the mileage.</p>}
        </div>
      </div>

      <div className={row}>
        <span className={`${ico} bg-violet-50 text-violet-600`}><Wallet size={15} /></span>
        <div className="min-w-0 text-[13px] leading-snug w-full">
          {cost.total > 0 ? (<>
            <p className="font-bold text-slate-800">{sym}{n0(cost.total)} in total · {sym}{n0(cost.thisYear)} this year</p>
            <p className="text-slate-500">
              {cost.perMonth ? `${sym}${n0(cost.perMonth)} a month` : ''}{cost.perMonth && cost.perKm ? ' · ' : ''}{cost.perKm ? `${sym}${(Math.round(cost.perKm * 100) / 100).toLocaleString()} per km all-in` : ''}
            </p>
            <div className="flex flex-wrap gap-x-3 gap-y-0.5 mt-1 text-[11px] text-slate-400">
              {kinds.map(([k, v]) => <span key={k}>{KIND_LABEL[k] || k} {sym}{n0(v)}</span>)}
            </div>
            {cost.byYear.length > 1 && (
              <div className="flex flex-wrap gap-x-3 text-[11px] text-slate-400">{cost.byYear.slice(0, 4).map((y) => <span key={y.year}>{y.year}: {sym}{n0(y.total)}</span>)}</div>
            )}
          </>) : <p className="text-slate-400">Costs add up here as you log entries.</p>}
        </div>
      </div>

      {tyre && (
        <div className={row}>
          <span className={`${ico} bg-sky-50 text-sky-600`}><Gauge size={15} /></span>
          <div className="min-w-0 text-[13px] leading-snug flex-1">
            <p className="font-bold text-slate-800 flex items-center gap-1.5">
              {tyre.latest} PSI
              {tyre.delta !== null && (
                <span className={`inline-flex items-center gap-0.5 text-[12px] ${tyre.direction === 'down' ? 'text-rose-600' : tyre.direction === 'up' ? 'text-emerald-600' : 'text-slate-400'}`}>
                  {tyre.direction === 'down' ? <TrendingDown size={13} /> : tyre.direction === 'up' ? <TrendingUp size={13} /> : <Minus size={13} />}
                  {tyre.delta > 0 ? '+' : ''}{tyre.delta}
                </span>
              )}
              <Spark values={tyre.series} />
            </p>
            <p className="text-slate-400 text-[11px]">average {n1(tyre.average)} PSI over your last {tyre.series.length} readings</p>
          </div>
        </div>
      )}

      {links.length > 0 && (
        <div className={row}>
          <span className={`${ico} bg-amber-50 text-amber-600`}><Sparkles size={15} /></span>
          <div className="min-w-0 text-[12px] leading-snug text-slate-500">
            {links.map((l) => (
              <p key={l.factor}>
                <span className="font-bold text-slate-700">{l.factor}:</span>{' '}
                {Math.abs(l.r) < 0.3 ? 'no clear link with mileage' : l.r > 0 ? 'higher goes with better mileage' : 'higher goes with worse mileage'} (r {l.r}, {l.n} fills)
              </p>
            ))}
          </div>
        </div>
      )}
    </div>
  );
}
