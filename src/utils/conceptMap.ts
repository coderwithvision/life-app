import * as MM from './mindMap';

/**
 * Turns the "Science concept map" (a list of concepts that each name their parents) into a mind map of this app:
 * one node per concept, a link from every parent to its child, the colour set by the subject, the year / authors /
 * status in the sub-info bubbles, and the definition, summary, example and assumptions in the node's note.
 * Importing again updates the same nodes in place (matched by id), so positions you moved are kept.
 */

export interface Concept {
  id: string;
  name: string;
  subject?: string;
  status?: string; // 'named' = not yet taught, 'explained'
  year?: string;
  authors?: string[];
  parents?: string[];
  assumptions?: string[];
  definition?: string;
  summary?: string;
  example?: string;
  review?: string;
}

export const SCIENCE_MAP_TITLE = 'Science concept map';
/** The sub-info bubbles of the concept map. The ids are the old corner names, so earlier imports keep their text. */
export const SCIENCE_SUBS: MM.SubInfo[] = [{ id: 'tl', label: 'Year' }, { id: 'tr', label: 'Authors' }, { id: 'bl', label: 'Status' }];
const NODE_PREFIX = 'sc_';

const SUBJECT_COLOR: Record<string, string> = {
  Mathematics: 'violet',
  Mechanics: 'amber',
  Electromagnetism: 'emerald',
  'Special relativity': 'sky',
  'General relativity': 'rose',
};

export const nodeIdFor = (conceptId: string) => `${NODE_PREFIX}${conceptId}`;

const clean = (s: unknown) => String(s ?? '').replace(/\s+/g, ' ').trim();
/** "Heaviside (modern form)" -> "Heaviside" */
const shortAuthor = (a: string) => clean(a).replace(/\s*\(.*?\)\s*/g, '').trim();

export function conceptNote(c: Concept): string {
  const parts: string[] = [];
  if (clean(c.definition)) parts.push(`Definition: ${clean(c.definition)}`);
  if (clean(c.summary)) parts.push(`Summary: ${clean(c.summary)}`);
  if (clean(c.example)) parts.push(`Example: ${clean(c.example)}`);
  const ass = (c.assumptions || []).map(clean).filter(Boolean);
  if (ass.length) parts.push(`Assumptions:\n${ass.map((a) => `• ${a}`).join('\n')}`);
  if (clean(c.review)) parts.push(`Review: ${clean(c.review)}`);
  let note = parts.join('\n\n');
  if (note.length > MM.MAX_NOTE) note = note.slice(0, MM.MAX_NOTE - 1).trimEnd() + '…';
  return note;
}

export function conceptInfo(c: Concept): MM.NodeInfo {
  const info: MM.NodeInfo = {};
  if (clean(c.year)) info.tl = clean(c.year);
  const who = (c.authors || []).map(shortAuthor).filter(Boolean).join(', ');
  if (who) info.tr = who;
  info.bl = c.status === 'named' ? 'Not taught yet' : 'Explained';
  return info;
}

/**
 * Builds the map, or updates `existing` with the concepts: new concepts are added, known ones get their text, note,
 * details and links refreshed, and everything else on the map (your own nodes, your positions) is left alone.
 */
export function conceptsToMap(concepts: Concept[], existing?: MM.MapData): MM.MapData {
  const list = concepts.filter((c) => c && typeof c.id === 'string' && clean(c.name));
  const known = new Set(list.map((c) => c.id));
  const base: MM.MapData = existing ? { ...existing, nodes: [...existing.nodes], links: [...existing.links] } : { nodes: [], links: [] };
  const index = new Map(base.nodes.map((n, i) => [n.id, i]));
  const fresh: string[] = [];

  for (const c of list) {
    const id = nodeIdFor(c.id);
    const patch = {
      text: clean(c.name).slice(0, MM.MAX_TEXT),
      color: SUBJECT_COLOR[c.subject || ''] || MM.DEFAULT_COLOR,
      note: conceptNote(c) || undefined,
      info: conceptInfo(c),
    };
    const at = index.get(id);
    if (at === undefined) {
      base.nodes.push({ id, x: 0, y: 0, ...patch });
      index.set(id, base.nodes.length - 1);
      fresh.push(id);
    } else {
      base.nodes[at] = { ...base.nodes[at], ...patch };
    }
  }

  const have = new Set(base.links.map((l) => `${l.from}>${l.to}`));
  for (const c of list) {
    for (const p of c.parents || []) {
      if (!known.has(p) || p === c.id) continue;
      const key = `${nodeIdFor(p)}>${nodeIdFor(c.id)}`;
      if (have.has(key)) continue;
      have.add(key);
      base.links.push({ from: nodeIdFor(p), to: nodeIdFor(c.id) });
    }
  }

  // The three concept details are always there; anything else the map already has stays, in its order.
  const subs = [...(base.subs || [])];
  for (const w of SCIENCE_SUBS) {
    const at = subs.findIndex((x) => x.id === w.id);
    if (at >= 0) subs[at] = { ...subs[at], label: w.label }; else subs.push(w);
  }
  base.subs = subs;

  // Lay out: a first import is arranged completely; an update only places the new concepts, so nothing you moved jumps.
  const laid = MM.tidy(base);
  if (!existing) return laid;
  const spot = new Map(laid.nodes.map((n) => [n.id, n]));
  return { ...base, nodes: base.nodes.map((n) => (fresh.includes(n.id) ? { ...n, x: spot.get(n.id)!.x, y: spot.get(n.id)!.y } : n)) };
}
