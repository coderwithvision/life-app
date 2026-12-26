/**
 * A tiny PDF writer with no dependencies: pages, text (also turned to read upwards), lines, rectangles and a tick / cross.
 * Coordinates are in millimetres from the TOP-LEFT of the page. Text uses the built-in Helvetica fonts, so Latin letters
 * only (anything else is shown as "?").
 */

const PT = 72 / 25.4;
export const A4 = { w: 210, h: 297 };

// Helvetica and Helvetica-Bold advance widths (per 1000 em) for the characters 32..126.
const W_REG = [278, 278, 355, 556, 556, 889, 667, 191, 333, 333, 389, 584, 278, 333, 278, 278, 556, 556, 556, 556, 556, 556, 556, 556, 556, 556, 278, 278, 584, 584, 584, 556, 1015, 667, 667, 722, 722, 667, 611, 778, 722, 278, 500, 667, 556, 833, 722, 778, 667, 778, 722, 667, 611, 722, 667, 944, 667, 667, 611, 278, 278, 278, 469, 556, 333, 556, 556, 500, 556, 556, 278, 556, 556, 222, 222, 500, 222, 833, 556, 556, 556, 556, 333, 500, 278, 556, 500, 722, 500, 500, 500, 334, 260, 334, 584];
const W_BOLD = [278, 333, 474, 556, 556, 889, 722, 238, 333, 333, 389, 584, 278, 333, 278, 278, 556, 556, 556, 556, 556, 556, 556, 556, 556, 556, 333, 333, 584, 584, 584, 611, 975, 722, 722, 722, 722, 667, 611, 778, 722, 278, 556, 722, 611, 833, 722, 778, 667, 778, 722, 667, 611, 722, 667, 944, 667, 667, 611, 333, 278, 333, 584, 556, 333, 556, 611, 556, 611, 556, 333, 611, 611, 278, 278, 556, 278, 889, 611, 611, 611, 611, 389, 556, 333, 611, 556, 778, 556, 556, 500, 389, 280, 389, 584];

// Characters outside plain ASCII that the WinAnsi encoding has.
const WIN: Record<string, number> = { '…': 0x85, '‘': 0x91, '’': 0x92, '“': 0x93, '”': 0x94, '•': 0x95, '–': 0x96, '—': 0x97 };
const code = (ch: string): number => {
  const c = ch.charCodeAt(0);
  if (c >= 32 && c < 127) return c;
  if (c >= 0xa0 && c <= 0xff) return c;
  return WIN[ch] ?? 63; // "?"
};

/** Width of a text in millimetres. */
export function textWidth(text: string, size: number, bold = false): number {
  const table = bold ? W_BOLD : W_REG;
  let w = 0;
  for (const ch of text) { const c = code(ch); w += c >= 32 && c < 127 ? table[c - 32] : 556; }
  return (w / 1000) * size / PT;
}

/** The text cut to fit a width, with an ellipsis if it had to be shortened. */
export function fitText(text: string, maxMm: number, size: number, bold = false): string {
  if (textWidth(text, size, bold) <= maxMm) return text;
  let t = text;
  while (t.length > 1 && textWidth(`${t}…`, size, bold) > maxMm) t = t.slice(0, -1);
  return `${t.trimEnd()}…`;
}

/** Splits a text into lines no wider than maxMm (words first, long words are cut). At most maxLines; the last gets an ellipsis. */
export function wrapText(text: string, maxMm: number, size: number, bold = false, maxLines = 99): string[] {
  const lines: string[] = [];
  let cur = '';
  const push = () => { if (cur) lines.push(cur); cur = ''; };
  for (const word of text.split(/\s+/).filter(Boolean)) {
    const trial = cur ? `${cur} ${word}` : word;
    if (textWidth(trial, size, bold) <= maxMm) { cur = trial; continue; }
    push();
    let w = word;
    while (textWidth(w, size, bold) > maxMm && w.length > 1) {
      let n = w.length - 1;
      while (n > 1 && textWidth(w.slice(0, n), size, bold) > maxMm) n--;
      lines.push(w.slice(0, n)); w = w.slice(n);
    }
    cur = w;
  }
  push();
  if (lines.length > maxLines) { const keep = lines.slice(0, maxLines); keep[maxLines - 1] = fitText(`${keep[maxLines - 1]}…`, maxMm, size, bold); return keep; }
  return lines;
}

export type Rgb = [number, number, number]; // 0..1
export const rgb = (hex: string): Rgb => [parseInt(hex.slice(1, 3), 16) / 255, parseInt(hex.slice(3, 5), 16) / 255, parseInt(hex.slice(5, 7), 16) / 255];
const col = (c: Rgb) => c.map((v) => v.toFixed(3)).join(' ');
const num = (n: number) => (Math.round(n * 100) / 100).toString();
const esc = (text: string) => {
  let out = '';
  for (const ch of text) {
    const c = code(ch);
    if (c === 40 || c === 41 || c === 92) out += `\\${String.fromCharCode(c)}`;
    else if (c < 127 && c >= 32) out += String.fromCharCode(c);
    else out += `\\${c.toString(8).padStart(3, '0')}`;
  }
  return out;
};

export class PdfPage {
  readonly ops: string[] = [];
  constructor(readonly w: number, readonly h: number) {}
  private x(v: number) { return num(v * PT); }
  private y(v: number) { return num((this.h - v) * PT); }

  /** Text with its left edge (or centre / right edge) at x and its baseline at y. rotate = 90 reads from the bottom upwards. */
  text(s: string, x: number, y: number, o: { size?: number; bold?: boolean; color?: Rgb; align?: 'left' | 'center' | 'right'; rotate?: 0 | 90 } = {}): void {
    if (!s) return;
    const size = o.size ?? 9;
    const w = textWidth(s, size, !!o.bold);
    const shift = o.align === 'center' ? -w / 2 : o.align === 'right' ? -w : 0;
    const c = o.color ?? [0, 0, 0];
    const f = o.bold ? 'F2' : 'F1';
    if (o.rotate === 90) {
      // reading upwards: the text runs along -y on the page (towards the top), so the start is at the bottom
      this.ops.push(`BT /${f} ${num(size)} Tf ${col(c)} rg 0 1 -1 0 ${this.x(x)} ${this.y(y - shift)} Tm (${esc(s)}) Tj ET`);
    } else {
      this.ops.push(`BT /${f} ${num(size)} Tf ${col(c)} rg 1 0 0 1 ${this.x(x + shift)} ${this.y(y)} Tm (${esc(s)}) Tj ET`);
    }
  }
  line(x1: number, y1: number, x2: number, y2: number, o: { w?: number; color?: Rgb } = {}): void {
    this.ops.push(`${col(o.color ?? [0, 0, 0])} RG ${num((o.w ?? 0.2) * PT)} w ${this.x(x1)} ${this.y(y1)} m ${this.x(x2)} ${this.y(y2)} l S`);
  }
  rect(x: number, y: number, w: number, h: number, o: { fill?: Rgb; stroke?: Rgb; lw?: number } = {}): void {
    const path = `${this.x(x)} ${this.y(y + h)} ${num(w * PT)} ${num(h * PT)} re`;
    if (o.fill && o.stroke) this.ops.push(`${col(o.fill)} rg ${col(o.stroke)} RG ${num((o.lw ?? 0.2) * PT)} w ${path} B`);
    else if (o.fill) this.ops.push(`${col(o.fill)} rg ${path} f`);
    else if (o.stroke) this.ops.push(`${col(o.stroke)} RG ${num((o.lw ?? 0.2) * PT)} w ${path} S`);
  }
  /** A tick centred on (cx, cy), about `s` mm wide. */
  tick(cx: number, cy: number, s: number, color: Rgb): void {
    this.ops.push(`${col(color)} RG ${num(s * 0.2 * PT)} w 1 J 1 j ${this.x(cx - s * 0.42)} ${this.y(cy + s * 0.02)} m ${this.x(cx - s * 0.12)} ${this.y(cy + s * 0.34)} l ${this.x(cx + s * 0.46)} ${this.y(cy - s * 0.36)} l S`);
  }
  cross(cx: number, cy: number, s: number, color: Rgb): void {
    const d = s * 0.34;
    this.ops.push(`${col(color)} RG ${num(s * 0.2 * PT)} w 1 J ${this.x(cx - d)} ${this.y(cy - d)} m ${this.x(cx + d)} ${this.y(cy + d)} l S ${this.x(cx - d)} ${this.y(cy + d)} m ${this.x(cx + d)} ${this.y(cy - d)} l S`);
  }
}

export class PdfDoc {
  readonly pages: PdfPage[] = [];
  constructor(private title = 'Report') {}
  addPage(w = A4.w, h = A4.h): PdfPage { const p = new PdfPage(w, h); this.pages.push(p); return p; }

  /** The finished file. */
  build(): Uint8Array {
    const objs: string[] = [];
    const add = (body: string) => { objs.push(body); return objs.length; };
    const catalog = add('');            // 1
    const pagesObj = add('');           // 2
    const f1 = add('<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica /Encoding /WinAnsiEncoding >>');
    const f2 = add('<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica-Bold /Encoding /WinAnsiEncoding >>');
    const info = add(`<< /Title (${esc(this.title)}) /Producer (Life) >>`);
    const kids: number[] = [];
    for (const p of this.pages) {
      const stream = p.ops.join('\n');
      const content = add(`<< /Length ${stream.length} >>\nstream\n${stream}\nendstream`);
      const page = add(`<< /Type /Page /Parent ${pagesObj} 0 R /MediaBox [0 0 ${num(p.w * PT)} ${num(p.h * PT)}] /Resources << /Font << /F1 ${f1} 0 R /F2 ${f2} 0 R >> >> /Contents ${content} 0 R >>`);
      kids.push(page);
    }
    objs[catalog - 1] = `<< /Type /Catalog /Pages ${pagesObj} 0 R >>`;
    objs[pagesObj - 1] = `<< /Type /Pages /Kids [${kids.map((k) => `${k} 0 R`).join(' ')}] /Count ${kids.length} >>`;
    let out = '%PDF-1.4\n';
    const offsets: number[] = [];
    objs.forEach((body, i) => { offsets.push(out.length); out += `${i + 1} 0 obj\n${body}\nendobj\n`; });
    const xref = out.length;
    out += `xref\n0 ${objs.length + 1}\n0000000000 65535 f \n`;
    for (const o of offsets) out += `${String(o).padStart(10, '0')} 00000 n \n`;
    out += `trailer\n<< /Size ${objs.length + 1} /Root ${catalog} 0 R /Info ${info} 0 R >>\nstartxref\n${xref}\n%%EOF\n`;
    const bytes = new Uint8Array(out.length);
    for (let i = 0; i < out.length; i++) bytes[i] = out.charCodeAt(i) & 255; // every character is below 256 by construction
    return bytes;
  }
}
