import { PdfDoc, PdfPage, fitText, rgb, textWidth, wrapText, A4 } from '../lib/pdfLite';
import { ageOnDay, allSlots, daysBetween, pdfDate, slotCodes, slotLabel, slotMinutes, weekdayOf, type MedSettings, type Person, type Report, type ReportRow } from './medLogic';

const WEEK = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];
const INK = rgb('#0f172a'), GREY = rgb('#475569'), LINE = rgb('#94a3b8'), SOFT = rgb('#e2e8f0'), HEAD = rgb('#f1f5f9'), ZEBRA = rgb('#f8fafc');
const GREEN = rgb('#059669'), RED = rgb('#e11d48'), ROSE = rgb('#ffe4e6');

const M = 10;            // page margin, mm
const DATE_W = 25;       // "05 Dec 2026"
const DAY_W = 11;        // "Mon"
const ROW_H = 5.8, MIN_ROW_H = 4.9;
const SUB_H = 6;         // timing codes row
const MIN_COL = 5.2, MAX_COL = 9;

export interface PdfGroup { key: string; label: string; slots: string[] }

/** One column group per medicine and dose: "Tab Metformin 500 mg", with the timings it had in the period. */
export function pdfGroups(r: Report, settings: MedSettings): PdfGroup[] {
  const order = allSlots(settings.customSlots).map((x) => x.id);
  const rank = (slot: string) => { const i = order.indexOf(slot); return i < 0 ? order.length : i; };
  const groups: PdfGroup[] = [];
  for (const m of r.perMed) {
    const mine = r.rows.filter((x) => x.groupId === m.groupId);
    const doses: string[] = [];
    for (const x of [...mine].sort((a, b) => a.day.localeCompare(b.day))) if (!doses.includes(x.dose)) doses.push(x.dose);
    for (const dose of doses.length ? doses : ['']) {
      const slots = [...new Set(mine.filter((x) => x.dose === dose).map((x) => x.slot))].sort((a, b) => rank(a) - rank(b) || slotMinutes(a, settings) - slotMinutes(b, settings));
      if (!slots.length) continue;
      groups.push({ key: `${m.groupId}|${dose}`, label: `${m.name}${dose ? ` ${dose}` : ''}`.replace(/\s+/g, ' ').trim(), slots });
    }
  }
  return groups;
}

/** Splits the groups into pages of columns: as many as fit in the width. */
export function chunkGroups(groups: PdfGroup[], maxCols: number): PdfGroup[][] {
  const chunks: PdfGroup[][] = [];
  let cur: PdfGroup[] = [], n = 0;
  for (const g of groups) {
    if (cur.length && n + g.slots.length > maxCols) { chunks.push(cur); cur = []; n = 0; }
    cur.push(g); n += g.slots.length;
  }
  if (cur.length) chunks.push(cur);
  return chunks;
}

export const patientLine = (p: Pick<Person, 'name' | 'age' | 'ageOn' | 'gender'>, day: string): string[] => {
  const age = ageOnDay(p, day);
  const bits = [age !== null ? `Age ${age}` : '', p.gender ? p.gender : ''].filter(Boolean);
  return [p.name, bits.join(', ')].filter(Boolean);
};

/** The printed medicine record: A4 portrait. A1 = patient, B1 = period; vertical medicine names, timing codes, a row per date. */
export function reportPdf(person: Pick<Person, 'name' | 'age' | 'ageOn' | 'gender'>, r: Report, settings: MedSettings, madeOn: string): Uint8Array {
  const doc = new PdfDoc(`Medicine record - ${person.name}`);
  const codes = slotCodes(settings.customSlots);
  const groups = pdfGroups(r, settings);
  const days = daysBetween(r.from, r.through < r.to ? r.through : r.to);
  const usable = A4.w - 2 * M - DATE_W - DAY_W;
  const maxCols = Math.floor(usable / MIN_COL);
  const chunks = chunkGroups(groups, maxCols);
  if (!chunks.length) chunks.push([]);

  // the tallest vertical name decides the header height
  const labelSize = 7.5;
  const longest = Math.max(0, ...groups.map((g) => textWidth(g.label, labelSize, true)));
  const headH = Math.min(62, Math.max(34, longest + 4));

  // what was taken / missed per (day, group, slot)
  const byKey = new Map<string, ReportRow['status']>();
  for (const x of r.rows) byKey.set(`${x.day}|${x.groupId}|${x.dose}|${x.slot}`, x.status);

  const legend = (slots: string[]) => {
    const seen = [...new Set(slots)].sort((a, b) => slotMinutes(a, settings) - slotMinutes(b, settings));
    return seen.map((s) => `${codes[s] || s} = ${slotLabel(s, settings.customSlots)}`).join('   ·   ');
  };

  type Line = { kind: 'day'; day: string } | { kind: 'sum'; label: string; field: 'taken' | 'missed' };
  const lines: Line[] = [...days.map((day) => ({ kind: 'day' as const, day })), { kind: 'sum', label: 'Taken', field: 'taken' }, { kind: 'sum', label: 'Missed', field: 'missed' }];
  const bodyTop = M + 9 + headH + SUB_H;               // the page title takes 9 mm
  const bodyBottom = A4.h - M - 16;                    // legend + page footer
  let rowH = ROW_H;
  if (Math.floor((bodyBottom - bodyTop) / rowH) < lines.length && Math.floor((bodyBottom - bodyTop) / MIN_ROW_H) >= lines.length) rowH = (bodyBottom - bodyTop) / lines.length; // just over one page: squeeze onto one
  const perPage = Math.max(8, Math.floor((bodyBottom - bodyTop) / rowH + 1e-6));
  const pagesPerChunk = days.length ? Math.ceil(lines.length / perPage) : 1;
  const totalPages = chunks.length * pagesPerChunk;
  let pageNo = 0;

  chunks.forEach((chunk, ci) => {
    const cols = chunk.flatMap((g) => g.slots.map((slot) => ({ g, slot })));
    const colW = cols.length ? Math.min(MAX_COL, Math.max(MIN_COL, usable / cols.length)) : MIN_COL;
    const tableW = DATE_W + DAY_W + cols.length * colW;
    const x0 = M;
    // totals for this block of columns
    const sums = cols.map(() => ({ taken: 0, missed: 0 }));
    for (const day of days) cols.forEach((c, i) => {
      const st = byKey.get(`${day}|${c.g.key.split('|')[0]}|${c.g.key.slice(c.g.key.indexOf('|') + 1)}|${c.slot}`);
      if (st === 'taken' || st === 'extra') sums[i].taken++; else if (st === 'missed') sums[i].missed++;
    });

    for (let pi = 0; pi < pagesPerChunk; pi++) {
      const page = doc.addPage(); pageNo++;
      const slice = lines.slice(pi * perPage, (pi + 1) * perPage);
      drawHead(page, x0, M + 9, tableW, headH, chunk, cols.length, colW, patientLine(person, r.to), r, codes, settings);
      let y = bodyTop;
      slice.forEach((ln, ri) => {
        if (ln.kind === 'day') {
          if (ri % 2 === 1) page.rect(x0, y, tableW, rowH, { fill: ZEBRA });
          page.text(pdfDate(ln.day), x0 + 1.5, y + rowH - 1.7, { size: 8.5, bold: true, color: INK });
          const wd = weekdayOf(ln.day);
          page.text(WEEK[wd], x0 + DATE_W + 1.5, y + rowH - 1.7, { size: 8, color: wd === 0 ? RED : GREY });
          cols.forEach((c, i) => {
            const st = byKey.get(`${ln.day}|${c.g.key.split('|')[0]}|${c.g.key.slice(c.g.key.indexOf('|') + 1)}|${c.slot}`);
            const cx = x0 + DATE_W + DAY_W + i * colW + colW / 2, cy = y + rowH / 2;
            if (st === 'taken' || st === 'extra') page.tick(cx, cy, Math.min(3.6, colW - 1.6), GREEN);
            else if (st === 'missed') { page.rect(cx - colW / 2, y, colW, rowH, { fill: ROSE }); page.cross(cx, cy, Math.min(3.4, colW - 1.8), RED); }
          });
        } else {
          page.rect(x0, y, tableW, rowH, { fill: HEAD });
          page.text(ln.label, x0 + 1.5, y + rowH - 1.7, { size: 8.5, bold: true, color: INK });
          cols.forEach((_, i) => page.text(String(sums[i][ln.field]), x0 + DATE_W + DAY_W + i * colW + colW / 2, y + rowH - 1.7, { size: 8, bold: true, align: 'center', color: ln.field === 'missed' && sums[i].missed ? RED : INK }));
        }
        page.line(x0, y + rowH, x0 + tableW, y + rowH, { w: 0.1, color: SOFT });
        y += rowH;
      });
      // grid: vertical lines
      const gridBottom = y;
      page.line(x0, bodyTop - SUB_H - headH, x0, gridBottom, { w: 0.25, color: LINE });
      page.line(x0 + DATE_W, bodyTop - SUB_H - headH, x0 + DATE_W, gridBottom, { w: 0.25, color: LINE });
      page.line(x0 + DATE_W + DAY_W, bodyTop - SUB_H - headH, x0 + DATE_W + DAY_W, gridBottom, { w: 0.25, color: LINE });
      let cx = x0 + DATE_W + DAY_W;
      chunk.forEach((g) => { cx += g.slots.length * colW; page.line(cx, bodyTop - SUB_H - headH, cx, gridBottom, { w: 0.25, color: LINE }); });
      cols.forEach((_, i) => { const lx = x0 + DATE_W + DAY_W + i * colW; if (!chunk.some((g, gi) => { let n = 0; for (let k = 0; k < gi; k++) n += chunk[k].slots.length; return n * colW + x0 + DATE_W + DAY_W === lx; })) page.line(lx, bodyTop - SUB_H, lx, gridBottom, { w: 0.1, color: SOFT }); });
      page.line(x0 + tableW, bodyTop - SUB_H - headH, x0 + tableW, gridBottom, { w: 0.25, color: LINE });
      page.line(x0, gridBottom, x0 + tableW, gridBottom, { w: 0.25, color: LINE });

      // legend + footer
      const leg = wrapText(`${legend(cols.map((c) => c.slot))}`, A4.w - 2 * M, 7.5, false, 3);
      leg.forEach((t, i) => page.text(t, M, A4.h - M - 11 + i * 3.2, { size: 7.5, color: GREY }));
      const ly = A4.h - M - 3.6;
      page.tick(M + 1.6, ly - 1.1, 3, GREEN); page.text('taken', M + 4.2, ly, { size: 7.5, color: GREY });
      page.cross(M + 18, ly - 1.1, 3, RED); page.text('missed', M + 20.6, ly, { size: 7.5, color: GREY });
      page.text('blank = not scheduled', M + 36, ly, { size: 7.5, color: GREY });
      const where = chunks.length > 1 ? `Medicines ${ci + 1} of ${chunks.length} · ` : '';
      page.text(`${where}Page ${pageNo} of ${totalPages} · Prepared ${pdfDate(madeOn)}`, A4.w - M, A4.h - M - 3.6, { size: 7.5, color: GREY, align: 'right' });
    }
  });
  return doc.build();
}

function drawHead(page: PdfPage, x0: number, top: number, tableW: number, headH: number, chunk: PdfGroup[], nCols: number, colW: number, patient: string[], r: Report, codes: Record<string, string>, settings: MedSettings) {
  page.text('Medicine record', x0, top - 3, { size: 13, bold: true, color: INK });
  page.rect(x0, top, tableW, headH + SUB_H, { fill: HEAD });
  // A1: patient name, age, gender
  const nameLines = wrapText(patient[0] || '', DATE_W - 3, 9, true, 4);
  nameLines.forEach((t, i) => page.text(t, x0 + 1.5, top + 4.6 + i * 4, { size: 9, bold: true, color: INK }));
  if (patient[1]) page.text(patient[1], x0 + 1.5, top + 4.6 + nameLines.length * 4 + 0.6, { size: 8.5, color: GREY });
  // B1: the period, reading upwards
  const bx = x0 + DATE_W;
  page.text(`${pdfDate(r.from)}`, bx + DAY_W / 2 - 0.4, top + headH - 2, { size: 7.5, bold: true, rotate: 90, color: INK });
  page.text(`to ${pdfDate(r.to)}`, bx + DAY_W / 2 + 3.2, top + headH - 2, { size: 7.5, bold: true, rotate: 90, color: INK });
  // medicine names, written upwards, centred over their timings
  let gx = x0 + DATE_W + DAY_W;
  for (const g of chunk) {
    const w = g.slots.length * colW;
    const size = 7.5;
    const label = fitText(g.label, headH - 3, size, true);
    page.text(label, gx + w / 2 + size / 2 / 2.835 * 0.7, top + headH - 1.5, { size, bold: true, rotate: 90, color: INK });
    g.slots.forEach((s, i) => page.text(codes[s] || '?', gx + i * colW + colW / 2, top + headH + SUB_H - 1.8, { size: 6.8, bold: true, align: 'center', color: GREY }));
    gx += w;
  }
  page.text('Date', x0 + 1.5, top + headH + SUB_H - 1.8, { size: 8, bold: true, color: GREY });
  page.text('Day', x0 + DATE_W + 1.5, top + headH + SUB_H - 1.8, { size: 8, bold: true, color: GREY });
  page.line(x0, top, x0 + tableW, top, { w: 0.4, color: LINE });
  page.line(x0 + DATE_W + DAY_W, top + headH, x0 + tableW, top + headH, { w: 0.2, color: LINE });
  page.line(x0, top + headH + SUB_H, x0 + tableW, top + headH + SUB_H, { w: 0.4, color: LINE });
  void nCols; void settings;
}
