/** Geometry for the Routines "level map": rounds on a winding path from top to bottom. */

export const MAP_W = 360;
export const STEP_Y = 128;
export const TOP_PAD = 70;

export interface PathNode { x: number; y: number; labelLeft: boolean }

/** `count` rounds plus a finish chest at the end. x swings left and right like a candy-crush trail. */
export function pathNodes(count: number): PathNode[] {
  const out: PathNode[] = [];
  for (let i = 0; i < count; i++) {
    const x = Math.round(MAP_W / 2 + 86 * Math.sin(i * 1.25 + 0.6));
    out.push({ x, y: TOP_PAD + i * STEP_Y, labelLeft: x > MAP_W / 2 });
  }
  return out;
}

export function mapHeight(count: number): number {
  return TOP_PAD + Math.max(0, count) * STEP_Y + 20;
}

export interface Pt { x: number; y: number }

/**
 * Control points of the trail between node i and the next. The bow alternates left/right so that the trail
 * swings through every node on the same slant it arrives with (no kinks), and winds from side to side.
 */
export function segmentControls(a: Pt, b: Pt, i: number): [Pt, Pt] {
  const dy = b.y - a.y;
  const sign = i % 2 === 0 ? 1 : -1;
  const bow = 70;
  return [{ x: a.x + sign * bow, y: a.y + 0.4 * dy }, { x: b.x + sign * bow, y: b.y - 0.4 * dy }];
}

export function segmentPath(a: Pt, b: Pt, i = 0): string {
  const [c1, c2] = segmentControls(a, b, i);
  return `M ${a.x} ${a.y} C ${c1.x} ${c1.y}, ${c2.x} ${c2.y}, ${b.x} ${b.y}`;
}

/** Point on the trail between node i and the next, t from 0 to 1. */
export function trailPoint(a: Pt, b: Pt, i: number, t: number): Pt {
  const [c1, c2] = segmentControls(a, b, i);
  const u = 1 - t;
  return {
    x: u * u * u * a.x + 3 * u * u * t * c1.x + 3 * u * t * t * c2.x + t * t * t * b.x,
    y: u * u * u * a.y + 3 * u * u * t * c1.y + 3 * u * t * t * c2.y + t * t * t * b.y,
  };
}

/** 0-3 stars: all three only when everything is done. */
export function starsFor(done: number, total: number): number {
  if (total <= 0 || done <= 0) return 0;
  if (done >= total) return 3;
  return Math.min(2, Math.max(1, Math.floor((done / total) * 3)));
}
