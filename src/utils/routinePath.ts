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

/** Smooth S-curve between two nodes. */
export function segmentPath(a: { x: number; y: number }, b: { x: number; y: number }): string {
  const my = (a.y + b.y) / 2;
  return `M ${a.x} ${a.y} C ${a.x} ${my}, ${b.x} ${my}, ${b.x} ${b.y}`;
}

/** 0-3 stars: all three only when everything is done. */
export function starsFor(done: number, total: number): number {
  if (total <= 0 || done <= 0) return 0;
  if (done >= total) return 3;
  return Math.min(2, Math.max(1, Math.floor((done / total) * 3)));
}
