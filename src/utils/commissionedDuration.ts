/**
 * Commissioned Duration Utility for Inventory Assets
 * 
 * Accurately calculates and formats the duration an inventory product has been
 * in active service (commissioned) from its commissioning date up to today (or its decommissioning date).
 */

export interface CommissionedDurationInfo {
  isCommissioned: boolean;
  durationText: string;
  totalDays: number;
  years: number;
  months: number;
  days: number;
  startDateFormatted: string;
  endDateFormatted?: string;
  statusLabel: string;
  badgeColorClass: string;
}

export function getEffectiveInventoryStatus(item: {
  status?: string | null;
  dateOfCommissioning?: string | null;
  dateOfDecommissioning?: string | null;
}): 'purchased' | 'commissioned' | 'decommissioned' {
  if (item.status === 'decommissioned' || Boolean(item.dateOfDecommissioning && item.dateOfDecommissioning.trim() !== '')) {
    return 'decommissioned';
  }
  if (Boolean(item.dateOfCommissioning && item.dateOfCommissioning.trim() !== '') || item.status === 'commissioned') {
    return 'commissioned';
  }
  return 'purchased';
}

export function calculateCommissionedDuration(
  commissioningDateStr?: string | null,
  decommissioningDateStr?: string | null,
  status?: string,
  purchaseDateStr?: string | null
): CommissionedDurationInfo {
  const startDateStr = commissioningDateStr || (status === 'commissioned' ? purchaseDateStr : null);

  // If not commissioned or no valid start date
  if (!startDateStr) {
    if (status === 'purchased' && purchaseDateStr) {
      try {
        const pDate = new Date(purchaseDateStr + 'T00:00:00');
        if (!isNaN(pDate.getTime())) {
          const diffDays = Math.max(0, Math.floor((Date.now() - pDate.getTime()) / (1000 * 60 * 60 * 24)));
          return {
            isCommissioned: false,
            durationText: `${diffDays} days in stock (Purchased on ${purchaseDateStr})`,
            totalDays: diffDays,
            years: 0,
            months: 0,
            days: diffDays,
            startDateFormatted: purchaseDateStr,
            statusLabel: 'Purchased / Uncommissioned',
            badgeColorClass: 'bg-sky-50 text-sky-800 border-sky-200'
          };
        }
      } catch {
        // fallback
      }
    }

    return {
      isCommissioned: false,
      durationText: 'Not commissioned yet',
      totalDays: 0,
      years: 0,
      months: 0,
      days: 0,
      startDateFormatted: 'N/A',
      statusLabel: 'Uncommissioned',
      badgeColorClass: 'bg-slate-100 text-slate-600 border-slate-200'
    };
  }

  try {
    const startDate = new Date(startDateStr + 'T00:00:00');
    if (isNaN(startDate.getTime())) {
      return {
        isCommissioned: false,
        durationText: 'Invalid commissioning date',
        totalDays: 0,
        years: 0,
        months: 0,
        days: 0,
        startDateFormatted: startDateStr,
        statusLabel: 'Invalid Date',
        badgeColorClass: 'bg-rose-50 text-rose-700 border-rose-200'
      };
    }

    const isDecommissioned = status === 'decommissioned' || Boolean(decommissioningDateStr);
    let endDate = new Date();
    if (isDecommissioned && decommissioningDateStr) {
      const parsedEnd = new Date(decommissioningDateStr + 'T00:00:00');
      if (!isNaN(parsedEnd.getTime())) {
        endDate = parsedEnd;
      }
    }

    const diffMs = Math.max(0, endDate.getTime() - startDate.getTime());
    const totalDays = Math.floor(diffMs / (1000 * 60 * 60 * 24));

    // Calculate elapsed years, months, and days
    let years = endDate.getFullYear() - startDate.getFullYear();
    let months = endDate.getMonth() - startDate.getMonth();
    let days = endDate.getDate() - startDate.getDate();

    if (days < 0) {
      months -= 1;
      const prevMonthLastDay = new Date(endDate.getFullYear(), endDate.getMonth(), 0).getDate();
      days += prevMonthLastDay;
    }
    if (months < 0) {
      years -= 1;
      months += 12;
    }
    if (years < 0) {
      years = 0;
      months = 0;
      days = totalDays;
    }

    const parts: string[] = [];
    if (years > 0) parts.push(`${years} ${years === 1 ? 'yr' : 'yrs'}`);
    if (months > 0) parts.push(`${months} ${months === 1 ? 'mo' : 'mos'}`);
    if (years === 0 && days > 0) parts.push(`${days} ${days === 1 ? 'day' : 'days'}`);
    if (parts.length === 0) parts.push('1st day');

    const durationText = `${parts.join(' ')} (${totalDays.toLocaleString()} days)`;

    return {
      isCommissioned: true,
      durationText,
      totalDays,
      years,
      months,
      days,
      startDateFormatted: startDateStr,
      endDateFormatted: decommissioningDateStr || undefined,
      statusLabel: isDecommissioned ? 'Retired' : 'In Service',
      badgeColorClass: isDecommissioned
        ? 'bg-amber-50 text-amber-800 border-amber-200'
        : 'bg-emerald-50 text-emerald-800 border-emerald-200'
    };
  } catch (err) {
    console.error('Error calculating commissioned duration', err);
    return {
      isCommissioned: false,
      durationText: 'Date calculation error',
      totalDays: 0,
      years: 0,
      months: 0,
      days: 0,
      startDateFormatted: startDateStr,
      statusLabel: 'Error',
      badgeColorClass: 'bg-slate-100 text-slate-500 border-slate-200'
    };
  }
}
