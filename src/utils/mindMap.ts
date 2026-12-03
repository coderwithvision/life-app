/**
 * Mind map logic (no React, no Firebase), so it can be tested on its own.
 *
 * A map is a free graph: any node may have many children and many parents, and there is no level rule
 * (a "level 3" node may be a parent of a "level 2" node). Loops are allowed; every walk below is loop-safe.
 * One map is stored as ONE Firestore document, so the size limits below protect the 1 MiB document cap.
 */

export type MapNode = {
  id: string;
  text: string;
  x: number;
  y: number;
  color: string;
  note?: string;
  collapsed?: boolean;
};
/** `from` is the parent, `to` is the child. */
export type MapLink = { from: string; to: string };
export type MapData = { nodes: MapNode[]; links: MapLink[] };

export const NODE_W = 150;
export const NODE_H = 52;
export const GAP_X = 70;
export const GAP_Y = 24;

export const WARN_AT_NODES = 800;
export const SOFT_NODE_LIMIT = 1000;
export const HARD_NODE_LIMIT = 1500;
/** Firestore documents are capped at 1 MiB; stay well below it. */
export const MAX_DOC_BYTES = 900_000;
export const MAX_TEXT = 200;
export const MAX_NOTE = 1000;
export const COLOR_KEYS = ['sky', 'emerald', 'amber', 'rose', 'violet', 'teal', 'orange', 'slate'] as const;
export const DEFAULT_COLOR = 'sky';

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
  return { nodes, links };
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
  if (!parent) {
    const maxX = data.nodes.reduce((m, n) => Math.max(m, n.x), 0);
    return data.nodes.length ? { x: maxX + NODE_W + GAP_X, y: 0 } : { x: 0, y: 0 };
  }
  const kids = childrenOf(data, parent.id)
    .map((id) => data.nodes.find((n) => n.id === id))
    .filter(Boolean) as MapNode[];
  const x = parent.x + NODE_W + GAP_X;
  let y = kids.length ? Math.max(...kids.map((k) => k.y)) + NODE_H + GAP_Y : parent.y;
  // never land exactly on another node
  while (data.nodes.some((n) => Math.abs(n.x - x) < NODE_W * 0.6 && Math.abs(n.y - y) < NODE_H * 0.8)) y += NODE_H + GAP_Y;
  return { x, y };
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
    data: { nodes: [...data.nodes, node], links: [...data.links, ...parents.map((p) => ({ from: p, to: node.id }))] },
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
    if (x >= n.x && x <= n.x + NODE_W && y >= n.y && y <= n.y + NODE_H) return n.id;
  }
  return null;
}

/** Arrow from the edge of `a` to the edge of `b` (clipped to the boxes). Null when the boxes overlap. */
export function edgeEndpoints(a: MapNode, b: MapNode): { x1: number; y1: number; x2: number; y2: number } | null {
  const ax = a.x + NODE_W / 2, ay = a.y + NODE_H / 2;
  const bx = b.x + NODE_W / 2, by = b.y + NODE_H / 2;
  const dx = bx - ax, dy = by - ay;
  if (Math.abs(dx) < 1e-6 && Math.abs(dy) < 1e-6) return null;
  // scale so the ray leaves the rectangle
  const tA = Math.min(dx !== 0 ? NODE_W / 2 / Math.abs(dx) : Infinity, dy !== 0 ? NODE_H / 2 / Math.abs(dy) : Infinity);
  const tB = tA; // same box size on both ends
  if (tA + tB >= 1) return null;
  return { x1: ax + dx * tA, y1: ay + dy * tA, x2: bx - dx * tB, y2: by - dy * tB };
}

export type View = { x: number; y: number; k: number };

/** Pan/zoom that shows every node inside a w x h screen. */
export function fitView(nodes: MapNode[], w: number, h: number, pad = 40): View {
  if (!nodes.length || w <= 0 || h <= 0) return { x: w / 2 - NODE_W / 2, y: h / 2 - NODE_H / 2, k: 1 };
  const minX = Math.min(...nodes.map((n) => n.x));
  const maxX = Math.max(...nodes.map((n) => n.x + NODE_W));
  const minY = Math.min(...nodes.map((n) => n.y));
  const maxY = Math.max(...nodes.map((n) => n.y + NODE_H));
  const k = Math.max(0.15, Math.min(1.2, (w - pad * 2) / (maxX - minX), (h - pad * 2) / (maxY - minY)));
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
  const tallest = Math.max(...layers.map((l) => (l ? l.length : 0)));
  const pitchY = NODE_H + GAP_Y;
  const pitchX = NODE_W + GAP_X;
  const pos = new Map<string, { x: number; y: number }>();
  layers.forEach((layer, d) => {
    if (!layer) return;
    const offset = ((tallest - layer.length) * pitchY) / 2;
    layer.forEach((id, i) => pos.set(id, { x: d * pitchX, y: offset + i * pitchY }));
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
