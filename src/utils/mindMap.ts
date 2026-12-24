/**
 * Mind map logic (no React, no Firebase), so it can be tested on its own.
 *
 * A map is a free graph: any node may have many children and many parents, and there is no level rule
 * (a "level 3" node may be a parent of a "level 2" node). Loops are allowed; every walk below is loop-safe.
 * One map is stored as ONE Firestore document, so the size limits below protect the 1 MiB document cap.
 */

/**
 * Sub-info: small extra details that sit in bubbles around a node (a year, an author, a status...). A map defines any number of
 * them, in an order the person can change. Every node can fill each one in. With n of them, the bubbles sit 360/n degrees apart.
 */
export type SubInfo = { id: string; label: string };
/** The text a node has for each sub-info, by the sub-info's id. */
export type NodeInfo = Record<string, string>;

export type MapNode = {
  id: string;
  text: string;
  x: number;
  y: number;
  color: string;
  note?: string;
  collapsed?: boolean;
  info?: NodeInfo;
};
/** `from` is the parent, `to` is the child. */
export type MapLink = { from: string; to: string };
export type MapData = { nodes: MapNode[]; links: MapLink[]; subs?: SubInfo[] };

// Compact look: small text, tight boxes whose width follows the text.
export const FONT_PX = 11;
export const CHAR_W = 6.0;
export const NODE_PAD_X = 14;
export const LINE_H = 13;
export const WRAP_AT = 26; // longer texts wrap onto more lines inside a box this wide
export const NODE_H = 22;
export const NODE_W = Math.round(8 * CHAR_W + NODE_PAD_X); // a box holding the placeholder "New idea"
export const GAP_X = 34;
export const GAP_Y = 12;
export const CORNER_FONT_PX = 8.5;
export const CORNER_H = 11;
export const MAX_LABEL = 24;
export const MAX_SUBS = 12;
export const MAX_INFO = 120;

export const WARN_AT_NODES = 800;
export const SOFT_NODE_LIMIT = 1000;
export const HARD_NODE_LIMIT = 1500;
/** Firestore documents are capped at 1 MiB; stay well below it. */
export const MAX_DOC_BYTES = 900_000;
export const MAX_TEXT = 200;
export const MAX_NOTE = 1000;
export const COLOR_KEYS = ['sky', 'emerald', 'amber', 'rose', 'violet', 'teal', 'orange', 'slate'] as const;
export const DEFAULT_COLOR = 'slate';

// ---------------------------------------------------------------- basics

const byteLength = (s: string): number => {
  if (typeof TextEncoder !== 'undefined') return new TextEncoder().encode(s).length;
  return s.length;
};

export const estimateBytes = (data: MapData): number => byteLength(JSON.stringify(data));

export const emptyMap = (): MapData => ({ nodes: [], links: [] });

const finite = (n: unknown, fallback = 0): number => (typeof n === 'number' && Number.isFinite(n) ? n : fallback);

export function makeId(existing: Set<string>): string {
  for (;;) {
    const id = Math.random().toString(36).slice(2, 10);
    if (id.length >= 4 && !existing.has(id)) return id;
  }
}

const idSet = (data: MapData) => new Set(data.nodes.map((n) => n.id));

/** Cleans whatever came back from the database: right types, no links to missing nodes, no duplicates. */
export function sanitize(raw: any): MapData {
  const nodes: MapNode[] = [];
  const seen = new Set<string>();
  for (const n of Array.isArray(raw?.nodes) ? raw.nodes : []) {
    if (!n || typeof n.id !== 'string' || seen.has(n.id)) continue;
    seen.add(n.id);
    const node: MapNode = {
      id: n.id,
      text: String(n.text ?? '').slice(0, MAX_TEXT),
      x: finite(n.x),
      y: finite(n.y),
      color: (COLOR_KEYS as readonly string[]).includes(n.color) ? n.color : DEFAULT_COLOR,
    };
    if (typeof n.note === 'string' && n.note) node.note = n.note.slice(0, MAX_NOTE);
    if (n.collapsed === true) node.collapsed = true;
    const info = cleanInfo(n.info);
    if (info) node.info = info;
    nodes.push(node);
  }
  const links: MapLink[] = [];
  const linkSeen = new Set<string>();
  for (const l of Array.isArray(raw?.links) ? raw.links : []) {
    if (!l || !seen.has(l.from) || !seen.has(l.to) || l.from === l.to) continue;
    const key = `${l.from}>${l.to}`;
    if (linkSeen.has(key)) continue;
    linkSeen.add(key);
    links.push({ from: l.from, to: l.to });
  }
  const out: MapData = { nodes, links };
  // Newer maps store `subs` (ordered). Older ones stored four named corners: they become the first sub-infos, clockwise from the top left.
  const subs = Array.isArray(raw?.subs) ? cleanSubs(raw.subs) : legacySubs(raw?.corners);
  if (subs) out.subs = subs;
  return out;
}

const SUB_ID = /^[A-Za-z0-9_]{1,12}$/;

function cleanInfo(raw: any): NodeInfo | undefined {
  if (!raw || typeof raw !== 'object') return undefined;
  const out: NodeInfo = {};
  let count = 0;
  for (const k of Object.keys(raw)) {
    if (!SUB_ID.test(k) || count >= 40) continue;
    const v = typeof raw[k] === 'string' ? raw[k].trim().slice(0, MAX_INFO) : '';
    if (v) { out[k] = v; count++; }
  }
  return Object.keys(out).length ? out : undefined;
}

/** A clean ordered list of sub-infos: valid unique ids, trimmed labels, at most MAX_SUBS. Empty list = none. */
export function cleanSubs(raw: any): SubInfo[] | undefined {
  if (!Array.isArray(raw)) return undefined;
  const out: SubInfo[] = [];
  const seen = new Set<string>();
  for (const s of raw) {
    if (!s || typeof s.id !== 'string' || !SUB_ID.test(s.id) || seen.has(s.id)) continue;
    seen.add(s.id);
    out.push({ id: s.id, label: typeof s.label === 'string' ? s.label.replace(/\s+/g, ' ').trim().slice(0, MAX_LABEL) : '' });
    if (out.length >= MAX_SUBS) break;
  }
  return out.length ? out : undefined;
}

/** Old maps had four corners (tl, tr, bl, br) with optional names. They keep their ids, so what was typed is not lost. */
function legacySubs(corners: any): SubInfo[] | undefined {
  if (!corners || typeof corners !== 'object') return undefined;
  const out: SubInfo[] = [];
  for (const k of ['tl', 'tr', 'br', 'bl']) if (typeof corners[k] === 'string') out.push({ id: k, label: corners[k] });
  return cleanSubs(out);
}

/** The sub-infos of a map, in the order they were defined. */
export const subList = (data: Pick<MapData, 'subs'>): SubInfo[] => data.subs || [];

/** A new sub-info id that no other one uses. */
export function newSubId(existing: Iterable<string>): string {
  const used = new Set(existing);
  for (;;) {
    const id = `s${Math.random().toString(36).slice(2, 8)}`;
    if (!used.has(id)) return id;
  }
}

/** Moves the item at `from` to position `to` (used by the up / down arrows). */
export function moveItem<T>(list: T[], from: number, to: number): T[] {
  if (from === to || from < 0 || to < 0 || from >= list.length || to >= list.length) return list;
  const next = [...list];
  const [it] = next.splice(from, 1);
  next.splice(to, 0, it);
  return next;
}

/**
 * Replaces the map's sub-infos (any number, any order). What was typed under a sub-info that is no longer in the list is removed
 * from the nodes, so nothing invisible is left behind.
 */
export function setSubs(data: MapData, subs: SubInfo[] | undefined): MapData {
  const clean = cleanSubs(subs);
  const next: MapData = { ...data };
  if (clean) next.subs = clean;
  else delete next.subs;
  const keep = new Set((clean || []).map((x) => x.id));
  next.nodes = data.nodes.map((n) => {
    if (!n.info) return n;
    const info: NodeInfo = {};
    for (const [k, v] of Object.entries(n.info)) if (keep.has(k)) info[k] = v;
    const out = { ...n };
    if (Object.keys(info).length) out.info = info; else delete out.info;
    return out;
  });
  return next;
}

/** How many nodes have something typed under this sub-info. */
export const subUse = (data: MapData, id: string): number => data.nodes.reduce((c, n) => c + (n.info?.[id] ? 1 : 0), 0);

/** Where the i-th of n bubbles sits around a node, as an angle in degrees (0 = right, 90 = down). n = 4 gives the four corners. */
export const subAngle = (i: number, n: number): number => -90 - 180 / n + (i * 360) / n;

export const SUB_BUBBLE_H = CORNER_H + 3;
export type Bubble = { id: string; text: string; x: number; y: number; w: number; h: number; angle: number };

/**
 * The bubbles of one node: for each sub-info that has text, its position (top-left, relative to the node's own top-left) and size.
 * A bubble slides out from the node's centre along its angle until it just clears the box. Empty sub-infos leave their place free.
 */
export function bubblesFor(node: { text?: string; info?: NodeInfo }, subs: SubInfo[]): Bubble[] {
  const n = subs.length;
  if (!n || !node.info) return [];
  const { w, h } = nodeSize(node);
  const cx = w / 2, cy = h / 2;
  const out: Bubble[] = [];
  subs.forEach((s, i) => {
    const text = shortInfo(node.info?.[s.id], 3, 20);
    if (!text) return;
    const bw = Math.round(text.length * 4.9 + 10), bh = SUB_BUBBLE_H;
    const angle = subAngle(i, n);
    const dx = Math.cos((angle * Math.PI) / 180), dy = Math.sin((angle * Math.PI) / 180);
    let t = 0;
    const hits = (d: number) => {
      const bx = cx + dx * d, by = cy + dy * d;
      return Math.abs(bx - cx) < w / 2 + bw / 2 + 1 && Math.abs(by - cy) < h / 2 + bh / 2 + 1;
    };
    while (hits(t) && t < 400) t += 1;
    out.push({ id: s.id, text, w: bw, h: bh, angle, x: Math.round(cx + dx * t - bw / 2), y: Math.round(cy + dy * t - bh / 2) });
  });
  return out;
}

/** The first few words of a long text, ending in … when something was cut ("Objects in free…"). */
export function shortInfo(text: string | undefined, maxWords = 3, maxChars = 22): string {
  const t = String(text ?? '').trim().replace(/\s+/g, ' ');
  if (!t) return '';
  const words = t.split(' ');
  let out = words.slice(0, maxWords).join(' ');
  let cut = words.length > maxWords;
  while (out.length > maxChars && out.includes(' ')) {
    out = out.slice(0, out.lastIndexOf(' '));
    cut = true;
  }
  if (out.length > maxChars) {
    out = out.slice(0, maxChars - 1);
    cut = true;
  }
  return cut ? `${out}…` : out;
}

// ---------------------------------------------------------------- size of a node

/** Width and height of a node's box. Short texts get a tight single-line box; long ones wrap inside a fixed width. */
export function nodeSize(n: { text?: string }): { w: number; h: number } {
  const len = Math.max(1, String(n.text || 'New idea').length);
  if (len <= WRAP_AT) return { w: Math.max(26, Math.round(len * CHAR_W + NODE_PAD_X)), h: NODE_H };
  const lines = Math.min(4, Math.ceil(len / WRAP_AT));
  return { w: Math.round(WRAP_AT * CHAR_W + NODE_PAD_X), h: 9 + lines * LINE_H };
}

/** Extra room to leave around nodes so sub-info bubbles do not run into neighbours. */
export function cornerPad(data: Pick<MapData, 'subs'>): { x: number; y: number } {
  const n = subList(data).length;
  if (!n) return { x: 0, y: 0 };
  return { x: n >= 2 ? 56 : 40, y: n >= 3 ? CORNER_H * 2 : CORNER_H };
}

// ---------------------------------------------------------------- limits

export type LimitState = {
  nodes: number;
  links: number;
  bytes: number;
  level: 'ok' | 'warn' | 'full';
  message: string;
};

export function limitState(data: MapData): LimitState {
  const nodes = data.nodes.length;
  const links = data.links.length;
  const bytes = estimateBytes(data);
  let level: LimitState['level'] = 'ok';
  let message = '';
  if (nodes >= HARD_NODE_LIMIT || bytes >= MAX_DOC_BYTES) {
    level = 'full';
    message = 'This map is full. Start a second map for new ideas, or delete some nodes.';
  } else if (nodes >= SOFT_NODE_LIMIT) {
    level = 'warn';
    message = `Past ${SOFT_NODE_LIMIT} nodes the map gets slow and heavy. Consider splitting it into two maps.`;
  } else if (nodes >= WARN_AT_NODES) {
    level = 'warn';
    message = `${nodes} nodes. Maps work best under ${SOFT_NODE_LIMIT}.`;
  }
  return { nodes, links, bytes, level, message };
}

export const canAddNode = (data: MapData): boolean => limitState(data).level !== 'full';

// ---------------------------------------------------------------- graph walks (loop-safe)

export function parentsOf(data: MapData, id: string): string[] {
  return data.links.filter((l) => l.to === id).map((l) => l.from);
}
export function childrenOf(data: MapData, id: string): string[] {
  return data.links.filter((l) => l.from === id).map((l) => l.to);
}

function childIndex(data: MapData): Map<string, string[]> {
  const m = new Map<string, string[]>();
  for (const l of data.links) {
    const a = m.get(l.from);
    if (a) a.push(l.to);
    else m.set(l.from, [l.to]);
  }
  return m;
}

/** Every node reachable by following child links (the node itself is not included, even inside a loop). */
export function descendants(data: MapData, id: string): string[] {
  const kids = childIndex(data);
  const seen = new Set<string>();
  const stack = [...(kids.get(id) || [])];
  while (stack.length) {
    const cur = stack.pop()!;
    if (cur === id || seen.has(cur)) continue;
    seen.add(cur);
    for (const k of kids.get(cur) || []) if (!seen.has(k)) stack.push(k);
  }
  return [...seen];
}

/**
 * Nodes hidden because an ancestor is collapsed. A node stays visible if it can still be reached from the top
 * through a path that has no collapsed node on it (so a child with two parents is only hidden when ALL its
 * routes are collapsed). Parts of the map that sit in a loop with no entry point are treated as visible.
 */
export function hiddenIds(data: MapData): Set<string> {
  if (!data.nodes.some((n) => n.collapsed)) return new Set();
  const kids = childIndex(data);
  const hasParent = new Set(data.links.map((l) => l.to));
  const collapsed = new Set(data.nodes.filter((n) => n.collapsed).map((n) => n.id));
  const visible = new Set<string>();

  const expand = (start: string) => {
    const queue = [start];
    visible.add(start);
    while (queue.length) {
      const cur = queue.shift()!;
      if (collapsed.has(cur)) continue;
      for (const k of kids.get(cur) || []) {
        if (!visible.has(k)) {
          visible.add(k);
          queue.push(k);
        }
      }
    }
  };

  for (const n of data.nodes) if (!hasParent.has(n.id)) expand(n.id);

  for (;;) {
    const under = new Set<string>();
    for (const id of visible) {
      if (!collapsed.has(id)) continue;
      for (const d of descendants(data, id)) under.add(d);
    }
    const next = data.nodes.find((n) => !visible.has(n.id) && !under.has(n.id));
    if (!next) {
      const hidden = new Set<string>();
      for (const id of under) if (!visible.has(id)) hidden.add(id);
      return hidden;
    }
    expand(next.id);
  }
}

// ---------------------------------------------------------------- editing (all return new data)

export function childSpawnPosition(data: MapData, parentId: string | null): { x: number; y: number } {
  const parent = parentId ? data.nodes.find((n) => n.id === parentId) : null;
  const pad = cornerPad(data);
  if (!parent) {
    const right = data.nodes.reduce((m, n) => Math.max(m, n.x + nodeSize(n).w), 0);
    return data.nodes.length ? { x: right + GAP_X + pad.x, y: 0 } : { x: 0, y: 0 };
  }
  const kids = childrenOf(data, parent.id)
    .map((id) => data.nodes.find((n) => n.id === id))
    .filter(Boolean) as MapNode[];
  const x = parent.x + nodeSize(parent).w + GAP_X + pad.x;
  let y = kids.length ? Math.max(...kids.map((k) => k.y + nodeSize(k).h)) + GAP_Y + pad.y : parent.y;
  // never land on top of another node
  const step = NODE_H + GAP_Y + pad.y;
  const clash = (yy: number) => data.nodes.some((n) => { const sz = nodeSize(n); return x < n.x + sz.w && x + NODE_W > n.x && yy < n.y + sz.h && yy + NODE_H > n.y; });
  while (clash(y)) y += step;
  return { x, y };
}

/** A free spot to the left of a node, for a new parent. */
export function parentSpawnPosition(data: MapData, childId: string): { x: number; y: number } {
  const child = data.nodes.find((n) => n.id === childId);
  if (!child) return { x: 0, y: 0 };
  const pad = cornerPad(data);
  const x = child.x - NODE_W - GAP_X - pad.x;
  let y = child.y;
  const step = NODE_H + GAP_Y + pad.y;
  const clash = (yy: number) => data.nodes.some((n) => { const sz = nodeSize(n); return x < n.x + sz.w && x + NODE_W > n.x && yy < n.y + sz.h && yy + NODE_H > n.y; });
  while (clash(y)) y += step;
  return { x, y };
}

/** Adds a new, empty node that becomes a parent of `childId` (the child keeps its other parents). */
export function addParentNode(data: MapData, childId: string): { data: MapData; node: MapNode } | { error: string } {
  if (!data.nodes.some((n) => n.id === childId)) return { error: 'That node is gone.' };
  const pos = parentSpawnPosition(data, childId);
  const child = data.nodes.find((n) => n.id === childId)!;
  const r = addNode(data, { x: pos.x, y: pos.y, color: child.color });
  if ('error' in r) return r;
  return { node: r.node, data: { ...r.data, links: [...r.data.links, { from: r.node.id, to: childId }] } };
}

export function addNode(
  data: MapData,
  init: { text?: string; x?: number; y?: number; color?: string; parentIds?: string[] }
): { data: MapData; node: MapNode } | { error: string } {
  const state = limitState(data);
  if (state.level === 'full') return { error: state.message };
  const ids = idSet(data);
  const parents = (init.parentIds || []).filter((p) => ids.has(p));
  const pos =
    typeof init.x === 'number' && typeof init.y === 'number'
      ? { x: init.x, y: init.y }
      : childSpawnPosition(data, parents[0] ?? null);
  const parentColor = parents.length ? data.nodes.find((n) => n.id === parents[0])?.color : undefined;
  const node: MapNode = {
    id: makeId(ids),
    text: (init.text ?? '').slice(0, MAX_TEXT),
    x: Math.round(pos.x),
    y: Math.round(pos.y),
    color: init.color && (COLOR_KEYS as readonly string[]).includes(init.color) ? init.color : parentColor || DEFAULT_COLOR,
  };
  return {
    node,
    data: { ...data, nodes: [...data.nodes, node], links: [...data.links, ...parents.map((p) => ({ from: p, to: node.id }))] },
  };
}

export function updateNode(data: MapData, id: string, patch: Partial<Omit<MapNode, 'id'>>): MapData {
  return {
    ...data,
    nodes: data.nodes.map((n) => {
      if (n.id !== id) return n;
      const next = { ...n, ...patch };
      next.text = String(next.text ?? '').slice(0, MAX_TEXT);
      if (typeof next.note === 'string') {
        next.note = next.note.slice(0, MAX_NOTE);
        if (!next.note) delete next.note;
      }
      if (!next.collapsed) delete next.collapsed;
      const info = cleanInfo(next.info);
      if (info) next.info = info;
      else delete next.info;
      return next;
    }),
  };
}

export function moveNodes(data: MapData, ids: Iterable<string>, dx: number, dy: number): MapData {
  const set = new Set(ids);
  return { ...data, nodes: data.nodes.map((n) => (set.has(n.id) ? { ...n, x: Math.round(n.x + dx), y: Math.round(n.y + dy) } : n)) };
}

export function removeNode(data: MapData, id: string): MapData {
  return {
    ...data,
    nodes: data.nodes.filter((n) => n.id !== id),
    links: data.links.filter((l) => l.from !== id && l.to !== id),
  };
}

/** Links parent -> child. Loops are allowed; only self-links and repeats are refused. */
export function addLink(data: MapData, from: string, to: string): { data: MapData; ok: boolean; reason?: string } {
  const ids = idSet(data);
  if (from === to) return { data, ok: false, reason: 'A node cannot be its own parent.' };
  if (!ids.has(from) || !ids.has(to)) return { data, ok: false, reason: 'Node not found.' };
  if (data.links.some((l) => l.from === from && l.to === to)) return { data, ok: false, reason: 'Already linked.' };
  return { data: { ...data, links: [...data.links, { from, to }] }, ok: true };
}

export function removeLink(data: MapData, from: string, to: string): MapData {
  return { ...data, links: data.links.filter((l) => !(l.from === from && l.to === to)) };
}

/** True when linking from -> to would close a loop (shown as a hint; it is still allowed). */
export function wouldCloseLoop(data: MapData, from: string, to: string): boolean {
  return descendants(data, to).includes(from);
}

// ---------------------------------------------------------------- geometry

/** Which node sits under a point (later nodes are drawn on top, so they win). */
export function hitNode(data: MapData, x: number, y: number, ignore?: Set<string>): string | null {
  for (let i = data.nodes.length - 1; i >= 0; i--) {
    const n = data.nodes[i];
    if (ignore?.has(n.id)) continue;
    const sz = nodeSize(n);
    if (x >= n.x && x <= n.x + sz.w && y >= n.y && y <= n.y + sz.h) return n.id;
  }
  return null;
}

/** Arrow from the edge of `a` to the edge of `b` (clipped to the boxes). Null when the boxes overlap. */
export function edgeEndpoints(a: MapNode, b: MapNode): { x1: number; y1: number; x2: number; y2: number } | null {
  const sa = nodeSize(a), sb = nodeSize(b);
  const ax = a.x + sa.w / 2, ay = a.y + sa.h / 2;
  const bx = b.x + sb.w / 2, by = b.y + sb.h / 2;
  const dx = bx - ax, dy = by - ay;
  if (Math.abs(dx) < 1e-6 && Math.abs(dy) < 1e-6) return null;
  // how far along the centre-to-centre line each box's edge is
  const edge = (w: number, h: number) => Math.min(dx !== 0 ? w / 2 / Math.abs(dx) : Infinity, dy !== 0 ? h / 2 / Math.abs(dy) : Infinity);
  const tA = edge(sa.w, sa.h);
  const tB = edge(sb.w, sb.h);
  if (tA + tB >= 1) return null;
  return { x1: ax + dx * tA, y1: ay + dy * tA, x2: bx - dx * tB, y2: by - dy * tB };
}

export type View = { x: number; y: number; k: number };

/** Pan/zoom that shows every node inside a w x h screen. `grow` adds room (in map units) around everything, e.g. for corner details. */
export function fitView(nodes: MapNode[], w: number, h: number, pad = 24, grow = 0): View {
  if (!nodes.length || w <= 0 || h <= 0) return { x: w / 2 - NODE_W / 2, y: h / 2 - NODE_H / 2, k: 1 };
  const minX = Math.min(...nodes.map((n) => n.x)) - grow;
  const maxX = Math.max(...nodes.map((n) => n.x + nodeSize(n).w)) + grow;
  const minY = Math.min(...nodes.map((n) => n.y)) - grow;
  const maxY = Math.max(...nodes.map((n) => n.y + nodeSize(n).h)) + grow;
  const k = Math.max(0.15, Math.min(1.6, (w - pad * 2) / (maxX - minX), (h - pad * 2) / (maxY - minY)));
  return { k, x: (w - (maxX - minX) * k) / 2 - minX * k, y: (h - (maxY - minY) * k) / 2 - minY * k };
}

// ---------------------------------------------------------------- tidy layout

/**
 * Left-to-right layers. A node's layer is its shortest distance from a top node (a node with no parent).
 * Loops are cut where they come back to a node that already has a layer. Nodes keep the top-left corner
 * of the current map so the view does not jump.
 */
export function tidy(data: MapData): MapData {
  if (!data.nodes.length) return data;
  const kids = childIndex(data);
  const parents = new Map<string, string[]>();
  for (const l of data.links) {
    const a = parents.get(l.to);
    if (a) a.push(l.from);
    else parents.set(l.to, [l.from]);
  }
  const depth = new Map<string, number>();
  const bfs = (start: string) => {
    depth.set(start, 0);
    const q = [start];
    while (q.length) {
      const cur = q.shift()!;
      for (const k of kids.get(cur) || []) {
        if (!depth.has(k)) {
          depth.set(k, depth.get(cur)! + 1);
          q.push(k);
        }
      }
    }
  };
  for (const n of data.nodes) if (!parents.has(n.id)) bfs(n.id);
  for (const n of data.nodes) if (!depth.has(n.id)) bfs(n.id); // nodes that only sit inside loops

  const layers: string[][] = [];
  for (const n of data.nodes) {
    const d = depth.get(n.id)!;
    (layers[d] ||= []).push(n.id);
  }
  // reduce crossings: order each layer by the average slot of its parents (two sweeps)
  const slot = new Map<string, number>();
  layers.forEach((layer) => layer?.forEach((id, i) => slot.set(id, i)));
  for (let sweep = 0; sweep < 2; sweep++) {
    for (let d = 1; d < layers.length; d++) {
      const layer = layers[d];
      if (!layer) continue;
      const score = (id: string) => {
        const ps = (parents.get(id) || []).filter((p) => depth.get(p)! < d);
        return ps.length ? ps.reduce((s, p) => s + slot.get(p)!, 0) / ps.length : slot.get(id)!;
      };
      layer.sort((a, b) => score(a) - score(b));
      layer.forEach((id, i) => slot.set(id, i));
    }
  }
  const pad = cornerPad(data);
  const size = new Map(data.nodes.map((n) => [n.id, nodeSize(n)]));
  const colW = layers.map((layer) => (layer ? Math.max(...layer.map((id) => size.get(id)!.w)) : 0));
  const colX: number[] = [];
  colW.forEach((w, d) => { colX[d] = d === 0 ? 0 : colX[d - 1] + colW[d - 1] + GAP_X + pad.x; });
  const colH = layers.map((layer) => (layer ? layer.reduce((t, id) => t + size.get(id)!.h, 0) + (layer.length - 1) * (GAP_Y + pad.y) : 0));
  const tallest = Math.max(...colH);
  const pos = new Map<string, { x: number; y: number }>();
  layers.forEach((layer, d) => {
    if (!layer) return;
    let y = (tallest - colH[d]) / 2;
    for (const id of layer) {
      const sz = size.get(id)!;
      pos.set(id, { x: colX[d] + (colW[d] - sz.w) / 2, y });
      y += sz.h + GAP_Y + pad.y;
    }
  });
  const oldMinX = Math.min(...data.nodes.map((n) => n.x));
  const oldMinY = Math.min(...data.nodes.map((n) => n.y));
  return { ...data, nodes: data.nodes.map((n) => ({ ...n, x: Math.round(oldMinX + pos.get(n.id)!.x), y: Math.round(oldMinY + pos.get(n.id)!.y) })) };
}

// ---------------------------------------------------------------- undo / redo

export type History<T> = { past: T[]; present: T; future: T[] };
export const HISTORY_LIMIT = 60;

export const newHistory = <T,>(present: T): History<T> => ({ past: [], present, future: [] });

export function pushHistory<T>(h: History<T>, next: T): History<T> {
  if (next === h.present) return h;
  return { past: [...h.past, h.present].slice(-HISTORY_LIMIT), present: next, future: [] };
}
export function undo<T>(h: History<T>): History<T> {
  if (!h.past.length) return h;
  return { past: h.past.slice(0, -1), present: h.past[h.past.length - 1], future: [h.present, ...h.future] };
}
export function redo<T>(h: History<T>): History<T> {
  if (!h.future.length) return h;
  return { past: [...h.past, h.present], present: h.future[0], future: h.future.slice(1) };
}

// ---------------------------------------------------------------- layered view (L1, L2, L3 ...)

const byPlace = (a: MapNode, b: MapNode) => (a.y - b.y) || (a.x - b.x) || a.id.localeCompare(b.id);

/**
 * Level 1: the nodes that have no parent. A loop with nothing above it has no such node, so the first node of every
 * group that cannot be reached from a top node is added as well; nothing in the map is left without a way in.
 */
export function layerRoots(data: MapData): string[] {
  const ids = idSet(data);
  const hasParent = new Set<string>();
  for (const l of data.links) if (ids.has(l.from) && ids.has(l.to) && l.from !== l.to) hasParent.add(l.to);
  const sorted = [...data.nodes].sort(byPlace);
  const roots = sorted.filter((n) => !hasParent.has(n.id)).map((n) => n.id);
  const reached = new Set<string>(roots);
  for (const r of roots) for (const d of descendants(data, r)) reached.add(d);
  for (const n of sorted) {
    if (reached.has(n.id)) continue;
    roots.push(n.id);
    reached.add(n.id);
    for (const d of descendants(data, n.id)) reached.add(d);
  }
  return roots;
}

/** The children of one node, as they are laid out on the canvas (top to bottom, then left to right). A node with several parents is listed under each of them. */
export function layerChildren(data: MapData, id: string): string[] {
  const byId = new Map(data.nodes.map((n) => [n.id, n]));
  const seen = new Set<string>();
  const kids: MapNode[] = [];
  for (const l of data.links) {
    if (l.from !== id || l.to === id || seen.has(l.to)) continue;
    const n = byId.get(l.to);
    if (!n) continue;
    seen.add(l.to);
    kids.push(n);
  }
  return kids.sort(byPlace).map((n) => n.id);
}

/** Keeps the part of a drill-down path that is still valid (a node may have been deleted or unlinked since). */
export function layerPath(data: MapData, path: string[]): string[] {
  const ids = idSet(data);
  const out: string[] = [];
  for (const id of path) {
    if (!ids.has(id) || out.includes(id)) break;
    const ok = out.length === 0 ? layerRoots(data).includes(id) : layerChildren(data, out[out.length - 1]).includes(id);
    if (!ok) break;
    out.push(id);
  }
  return out;
}

/**
 * What the layered view shows under the last node of `trail` (or at level 1 when the trail is empty).
 * `kids` are the children you can go down into. `back` are children that are already on the trail: following them would
 * only go round a loop, so they are shown as a way back up (with the position in the trail) instead of a new level.
 * That keeps every trail shorter than the number of nodes, however the links loop.
 */
export function layerStep(data: MapData, trail: string[]): { kids: string[]; back: { id: string; at: number }[] } {
  if (!trail.length) return { kids: layerRoots(data), back: [] };
  const kids: string[] = [];
  const back: { id: string; at: number }[] = [];
  for (const id of layerChildren(data, trail[trail.length - 1])) {
    const at = trail.indexOf(id);
    if (at >= 0) back.push({ id, at });
    else kids.push(id);
  }
  return { kids, back };
}

/** How a card is described: what can be opened below it, and whether a loop leads back up. */
export function layerCard(data: MapData, trail: string[], id: string): { below: number; loops: number } {
  const next = [...trail, id];
  const { kids, back } = layerStep(data, next);
  return { below: kids.length, loops: back.length };
}

/** Groups of nodes that lead back to themselves (strongly connected groups of two or more), each in the order a walk meets them. */
export function layerLoops(data: MapData): string[][] {
  const ids = idSet(data);
  const adj = new Map<string, string[]>();
  for (const n of data.nodes) adj.set(n.id, []);
  for (const l of data.links) if (ids.has(l.from) && ids.has(l.to) && l.from !== l.to) adj.get(l.from)!.push(l.to);
  const index = new Map<string, number>();
  const low = new Map<string, number>();
  const onStack = new Set<string>();
  const stack: string[] = [];
  const groups: string[][] = [];
  let counter = 0;
  const order = [...data.nodes].sort(byPlace).map((n) => n.id);
  for (const start of order) {
    if (index.has(start)) continue;
    // iterative Tarjan, so a long chain of nodes cannot overflow the call stack
    const work: Array<{ v: string; i: number }> = [{ v: start, i: 0 }];
    index.set(start, counter); low.set(start, counter); counter++;
    stack.push(start); onStack.add(start);
    while (work.length) {
      const top = work[work.length - 1];
      const out = adj.get(top.v)!;
      if (top.i < out.length) {
        const w = out[top.i++];
        if (!index.has(w)) {
          index.set(w, counter); low.set(w, counter); counter++;
          stack.push(w); onStack.add(w);
          work.push({ v: w, i: 0 });
        } else if (onStack.has(w)) {
          low.set(top.v, Math.min(low.get(top.v)!, index.get(w)!));
        }
      } else {
        work.pop();
        if (work.length) { const parent = work[work.length - 1].v; low.set(parent, Math.min(low.get(parent)!, low.get(top.v)!)); }
        if (low.get(top.v) === index.get(top.v)) {
          const comp: string[] = [];
          let w: string;
          do { w = stack.pop()!; onStack.delete(w); comp.push(w); } while (w !== top.v);
          if (comp.length > 1) groups.push(comp);
        }
      }
    }
  }
  // present each group as a walk round it: start at its top-left node and follow links inside the group
  const place = new Map(order.map((id, i) => [id, i]));
  return groups.map((g) => {
    const inGroup = new Set(g);
    const start = [...g].sort((a, b) => place.get(a)! - place.get(b)!)[0];
    const seen = new Set<string>([start]);
    const walk = [start];
    const dfs = (v: string) => {
      for (const w of adj.get(v)!) {
        if (inGroup.has(w) && !seen.has(w)) { seen.add(w); walk.push(w); dfs(w); }
      }
    };
    dfs(start);
    return walk;
  }).sort((a, b) => place.get(a[0])! - place.get(b[0])!);
}

/** The shortest route down from level 1 to a node, as a trail ending at that node. */
export function layerTrailTo(data: MapData, id: string): string[] {
  const roots = layerRoots(data);
  const prev = new Map<string, string | null>();
  const queue: string[] = [];
  for (const r of roots) { prev.set(r, null); queue.push(r); }
  for (let qi = 0; qi < queue.length && !prev.has(id); qi++) {
    for (const c of layerChildren(data, queue[qi])) {
      if (!prev.has(c)) { prev.set(c, queue[qi]); queue.push(c); }
    }
  }
  if (!prev.has(id)) return [];
  const out: string[] = [];
  for (let cur: string | null | undefined = id; cur; cur = prev.get(cur)) out.unshift(cur);
  return out;
}
