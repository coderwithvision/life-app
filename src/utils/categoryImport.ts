/**
 * Parse pasted / uploaded text into task categories (tags) to create.
 *
 * Accepted input (any mix):
 *   Finance
 *   Health, #f43f5e, Heart          <- name, colour, icon  (colour and icon optional)
 *   Home<TAB>#f59e0b<TAB>Home       <- spreadsheet columns
 *   Travel, Hobbies, Learning       <- several names on one line
 * A header line such as "Name, Color, Icon" is skipped.
 */

export interface ParsedCategory {
  name: string;
  color: string;
  icon: string;
  status: 'new' | 'duplicate' | 'duplicate-in-list';
}

const PALETTE = ['#2563eb', '#059669', '#f59e0b', '#8b5cf6', '#f43f5e', '#0ea5e9', '#ec4899', '#eab308', '#14b8a6', '#64748b'];
const HEX = /^#?([0-9a-f]{3}|[0-9a-f]{6})$/i;
const HEADER_WORDS = new Set(['name', 'category', 'categories', 'tag', 'tags', 'area', 'context', 'sphere']);

export const MAX_CATEGORY_NAME = 40;
export const MAX_CATEGORIES_PER_IMPORT = 200;

function normalizeColor(raw: string | undefined): string | null {
  if (!raw) return null;
  const m = raw.trim().match(HEX);
  if (!m) return null;
  let hex = m[1].toLowerCase();
  if (hex.length === 3) hex = hex.split('').map((c) => c + c).join('');
  return `#${hex}`;
}

function splitLine(line: string): string[] {
  const delim = line.includes('\t') ? '\t' : line.includes(';') && !line.includes(',') ? ';' : ',';
  return line.split(delim).map((c) => c.trim().replace(/^"(.*)"$/, '$1').trim());
}

export function parseCategoryImport(text: string, existingNames: string[]): ParsedCategory[] {
  const existing = new Set(existingNames.map((n) => n.trim().toLowerCase()));
  const seen = new Set<string>();
  const out: ParsedCategory[] = [];
  const lines = text.replace(/^﻿/, '').split(/\r?\n/).map((l) => l.trim()).filter(Boolean);
  let paletteIndex = existing.size;

  const push = (rawName: string, rawColor?: string, rawIcon?: string) => {
    const name = rawName.replace(/\s+/g, ' ').trim().slice(0, MAX_CATEGORY_NAME);
    if (!name) return;
    const key = name.toLowerCase();
    let status: ParsedCategory['status'] = 'new';
    if (existing.has(key)) status = 'duplicate';
    else if (seen.has(key)) status = 'duplicate-in-list';
    seen.add(key);
    const color = normalizeColor(rawColor) || PALETTE[paletteIndex++ % PALETTE.length];
    const icon = /^[A-Za-z][A-Za-z0-9]*$/.test(rawIcon || '') ? (rawIcon as string) : 'Tag';
    out.push({ name, color, icon, status });
  };

  lines.forEach((line, i) => {
    // strip bullets / numbering: "- Home", "* Home", "1. Home"
    const cleaned = line.replace(/^([-*•]|\d+[.)])\s+/, '');
    const cells = splitLine(cleaned);
    if (cells.length === 0) return;

    // header row
    if (i === 0 && cells.every((c) => !c || HEADER_WORDS.has(c.toLowerCase()) || ['color', 'colour', 'icon'].includes(c.toLowerCase()))) return;

    // "name, colour[, icon]" row vs. a plain comma-separated list of names
    const second = cells[1];
    const looksStructured = cells.length <= 3 && !!second && second.startsWith('#') && !!normalizeColor(second);
    const tabStructured = cleaned.includes('\t') && cells.length <= 3;
    if (looksStructured || tabStructured) {
      push(cells[0], cells[1], cells[2]);
    } else {
      cells.forEach((c) => push(c));
    }
  });

  return out.slice(0, MAX_CATEGORIES_PER_IMPORT);
}
