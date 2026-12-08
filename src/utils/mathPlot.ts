/**
 * Math lab: turns what the user typed into something that can be drawn, and does the sampling.
 * Pure functions only (no React, no canvas, no WebGL), so everything here is tested on its own.
 *
 * What it can read:
 *   y = f(x)                    curve                       x^2 + y^2 = 9      implicit curve
 *   r = f(theta)                polar curve                 (cos(t), sin(t))   parametric curve (2 or 3 numbers)
 *   y > x^2                     shaded region               y' = f(x, y)       slope field + solution curve
 *   z = f(x, y)                 surface                     x^2 + y^2 + z^2 = 4  implicit surface
 *   (u, v, w)-style surfaces    (cos(u)*sin(v), sin(u)*sin(v), cos(v))
 *   eq1 ; eq2 ; eq3             systems: where the equations meet (curve or points)
 *   integral(f(x), x, a, b)     shaded area and its value
 * Everything is approximate (a finite grid), real-valued, and limited to a window the user chooses.
 */
import * as ME from './mathExpr';

export type Bounds2 = { xmin: number; xmax: number; ymin: number; ymax: number };
export type Bounds3 = Bounds2 & { zmin: number; zmax: number };

export const DEFAULT_2D: Bounds2 = { xmin: -10, xmax: 10, ymin: -7, ymax: 7 };
export const DEFAULT_3D: Bounds3 = { xmin: -5, xmax: 5, ymin: -5, ymax: 5, zmin: -5, zmax: 5 };
export const MAX_ROWS_PARTS = 3;

// ---------------------------------------------------------------- what a row can be

export type Fn = ME.Compiled;

export type Part =
  | { kind: 'explicit'; f: Fn }
  | { kind: 'implicit2'; f: Fn }
  | { kind: 'param2'; fx: Fn; fy: Fn; t0: number; t1: number }
  | { kind: 'polar'; f: Fn; t0: number; t1: number }
  | { kind: 'ineq2'; f: Fn; op: '<' | '<=' | '>' | '>=' }
  | { kind: 'ode'; f: Fn }
  | { kind: 'ode2'; f: Fn; init: { y0: number; v0: number } }
  | { kind: 'area'; f: Fn; a: number; b: number; value: number }
  | { kind: 'surface'; f: Fn }
  | { kind: 'implicit3'; f: Fn }
  | { kind: 'curve3'; fx: Fn; fy: Fn; fz: Fn; t0: number; t1: number }
  | { kind: 'psurface'; fx: Fn; fy: Fn; fz: Fn; u0: number; u1: number; v0: number; v1: number }
  | { kind: 'system'; dim: 2 | 3; fns: Fn[] };

export type ParsedRow =
  | {
      ok: true;
      dim: 2 | 3;
      part: Part;
      params: string[];
      setParams: (values: Record<string, number>) => void;
      label: string;
      /** The expression after derivatives / antiderivatives were worked out (only when that changed it). */
      derived?: string;
    }
  | { ok: false; error: string };

const PLOT_VARS = new Set(['x', 'y', 'z', 't', 'u', 'v', 'theta']);
const TWO_PI = 2 * Math.PI;

type Draft =
  | { kind: 'explicit'; node: ME.Node }
  | { kind: 'implicit2'; node: ME.Node }
  | { kind: 'param2'; nodes: ME.Node[]; t: [number, number] }
  | { kind: 'polar'; node: ME.Node; t: [number, number] }
  | { kind: 'ineq2'; node: ME.Node; op: '<' | '<=' | '>' | '>=' }
  | { kind: 'ode'; node: ME.Node }
  | { kind: 'ode2'; node: ME.Node }
  | { kind: 'area'; node: ME.Node; a: ME.Node; b: ME.Node }
  | { kind: 'surface'; node: ME.Node }
  | { kind: 'implicit3'; node: ME.Node }
  | { kind: 'curve3'; nodes: ME.Node[]; t: [number, number] }
  | { kind: 'psurface'; nodes: ME.Node[]; u: [number, number]; v: [number, number] };

const sym = (n: string): ME.Node => ({ t: 'sym', n });
const minus = (a: ME.Node, b: ME.Node): ME.Node => ({ t: 'bin', op: '-', a, b });
const isSym = (n: ME.Node, name: string) => n.t === 'sym' && n.n === name;
const freeOf = (n: ME.Node) => ME.freeSymbols(n);

/** Splits on a character that is not inside brackets. */
function splitTop(s: string, ch: string): string[] {
  const out: string[] = [];
  let depth = 0, last = 0;
  for (let i = 0; i < s.length; i++) {
    const c = s[i];
    if (c === '(' || c === '[' || c === '{') depth++;
    else if (c === ')' || c === ']' || c === '}') depth--;
    else if (c === ch && depth === 0) { out.push(s.slice(last, i)); last = i + 1; }
  }
  out.push(s.slice(last));
  return out;
}

/** Finds a top-level =, <, >, <=, >= and returns the two sides. */
function splitRelation(s: string): { l: string; r: string; op: '=' | '<' | '<=' | '>' | '>=' } | null {
  const text = s.replace(/≤/g, '<=').replace(/≥/g, '>=').replace(/==/g, '=');
  let depth = 0;
  for (let i = 0; i < text.length; i++) {
    const c = text[i];
    if (c === '(' || c === '[' || c === '{') depth++;
    else if (c === ')' || c === ']' || c === '}') depth--;
    else if (depth === 0 && (c === '=' || c === '<' || c === '>')) {
      let op = c as string;
      let len = 1;
      if ((c === '<' || c === '>') && text[i + 1] === '=') { op = c + '='; len = 2; }
      return { l: text.slice(0, i), r: text.slice(i + len), op: op as any };
    }
  }
  return null;
}

function constantValue(text: string, what: string): number {
  const node = ME.prepare(text);
  const bad = [...freeOf(node)];
  if (bad.length) throw new ME.MathError(`${what} must be a number (found ${bad[0]}).`);
  const v = ME.compile(node, []).f();
  if (!Number.isFinite(v)) throw new ME.MathError(`${what} is not a number.`);
  return v;
}

function pullRanges(text: string): { text: string; ranges: Record<string, [number, number]> } {
  const ranges: Record<string, [number, number]> = {};
  const re = /\s+for\s+(theta|t|u|v)\s+in\s*\[\s*([^,\]]+?)\s*,\s*([^\]]+?)\s*\]/gi;
  const rest = text.replace(re, (_m, name: string, a: string, b: string) => {
    const lo = constantValue(a, 'The start of the range'), hi = constantValue(b, 'The end of the range');
    if (!(hi > lo)) throw new ME.MathError('The end of the range must be bigger than the start.');
    ranges[name.toLowerCase()] = [lo, hi];
    return '';
  });
  return { text: rest, ranges };
}

function checkVars(node: ME.Node, allowed: string[], what: string) {
  for (const s of freeOf(node)) {
    if (PLOT_VARS.has(s) && !allowed.includes(s)) {
      throw new ME.MathError(`${what} cannot use ${s}. Use ${allowed.join(', ') || 'numbers only'}.`);
    }
  }
}

function draftOne(raw: string, ranges: Record<string, [number, number]>): Draft {
  const s = raw.trim();
  if (!s) throw new ME.MathError('');

  // y'' = f(x, y, v)   (v stands for y')
  let m = /^(?:d\s*2\s*y\s*\/\s*d\s*x\s*2|y\s*(?:''|′′|″))\s*=\s*(.+)$/i.exec(s);
  if (m) {
    const node = ME.prepare(m[1]);
    checkVars(node, ['x', 'y', 'v'], 'A second-order differential equation');
    return { kind: 'ode2', node };
  }

  // y' = f(x, y)
  m = /^(?:d\s*y\s*\/\s*d\s*x|y\s*['′])\s*=\s*(.+)$/i.exec(s);
  if (m) {
    const node = ME.prepare(m[1]);
    checkVars(node, ['x', 'y'], 'A differential equation');
    return { kind: 'ode', node };
  }

  // r = f(theta)
  m = /^r\s*=\s*(.+)$/i.exec(s);
  if (m) {
    const node = ME.prepare(m[1]);
    const fv = freeOf(node);
    if (!fv.has('x') && !fv.has('y') && !fv.has('z')) {
      checkVars(node, ['theta'], 'A polar equation');
      return { kind: 'polar', node, t: ranges.theta || [0, TWO_PI] };
    }
  }

  // (a, b) or (a, b, c): parametric curve or surface
  if (s.startsWith('(') && s.endsWith(')')) {
    const inner = s.slice(1, -1);
    const parts = splitTop(inner, ',');
    if (parts.length === 2 || parts.length === 3) {
      const nodes = parts.map((p) => ME.prepare(p));
      const used = new Set<string>();
      nodes.forEach((n) => freeOf(n).forEach((v) => { if (PLOT_VARS.has(v)) used.add(v); }));
      const surface = used.has('u') || used.has('v');
      if (surface) {
        if (nodes.length !== 3) throw new ME.MathError('A parametric surface needs three formulas: (x(u,v), y(u,v), z(u,v)).');
        nodes.forEach((n) => checkVars(n, ['u', 'v'], 'A parametric surface'));
        return { kind: 'psurface', nodes, u: ranges.u || [0, TWO_PI], v: ranges.v || [0, Math.PI] };
      }
      nodes.forEach((n) => checkVars(n, ['t'], 'A parametric curve'));
      if (nodes.length === 2) return { kind: 'param2', nodes, t: ranges.t || [0, TWO_PI] };
      return { kind: 'curve3', nodes, t: ranges.t || [0, TWO_PI] };
    }
  }

  const rel = splitRelation(s);
  if (rel) {
    const L = ME.prepare(rel.l), R = ME.prepare(rel.r);
    const both = new Set([...freeOf(L), ...freeOf(R)]);
    for (const v of ['t', 'u', 'v', 'theta']) {
      if (both.has(v)) throw new ME.MathError(`${v} is only used in parametric or polar formulas. Use x, y and z here.`);
    }
    const F = ME.simplify(minus(L, R));
    if (rel.op !== '=') {
      if (both.has('z')) throw new ME.MathError('Shaded inequalities are 2D only (x and y).');
      if (!both.has('x') && !both.has('y')) throw new ME.MathError('Nothing to shade: use x or y.');
      return { kind: 'ineq2', node: F, op: rel.op };
    }
    // y = f(x), either way round
    for (const [lhs, rhs] of [[L, R], [R, L]] as Array<[ME.Node, ME.Node]>) {
      if (isSym(lhs, 'y') && !freeOf(rhs).has('y') && !freeOf(rhs).has('z')) return { kind: 'explicit', node: rhs };
      if (isSym(lhs, 'z') && !freeOf(rhs).has('z')) return { kind: 'surface', node: rhs };
    }
    const fv = freeOf(F);
    if (fv.has('z')) return { kind: 'implicit3', node: F };
    if (fv.has('x') || fv.has('y')) return { kind: 'implicit2', node: F };
    throw new ME.MathError('Nothing to plot: the equation has no x, y or z.');
  }

  // no equals sign
  const node = ME.prepare(s);
  const fv = freeOf(node);
  if (node.t === 'int' && node.a && node.b && node.v === 'x') {
    const boundVars = [...freeOf(node.a), ...freeOf(node.b)].filter((v) => PLOT_VARS.has(v));
    if (boundVars.length === 0) return { kind: 'area', node: node.e, a: node.a, b: node.b };
  }
  for (const v of ['t', 'u', 'v', 'theta']) if (fv.has(v)) throw new ME.MathError(`Use x as the variable, for example y = sin(x). (${v} is for parametric and polar formulas.)`);
  if (fv.has('z')) throw new ME.MathError('Add an equals sign, for example x^2 + y^2 + z^2 = 4.');
  if (fv.has('y')) return { kind: 'surface', node };
  return { kind: 'explicit', node };
}

const argsFor = (d: Draft): string[] => {
  switch (d.kind) {
    case 'explicit': case 'area': return ['x'];
    case 'implicit2': case 'ineq2': case 'ode': case 'surface': return ['x', 'y'];
    case 'ode2': return ['x', 'y', 'v'];
    case 'implicit3': return ['x', 'y', 'z'];
    case 'param2': case 'curve3': return ['t'];
    case 'polar': return ['theta'];
    case 'psurface': return ['u', 'v'];
  }
};

const nodesOf = (d: Draft): ME.Node[] => ('nodes' in d ? d.nodes : d.kind === 'area' ? [d.node, d.a, d.b] : [d.node]);

const LABELS: Record<string, string> = {
  explicit: 'Curve y = f(x)', implicit2: 'Implicit curve', param2: 'Parametric curve', polar: 'Polar curve', ineq2: 'Shaded region',
  ode: 'Differential equation', ode2: 'Second-order differential equation (solved step by step; v means y′)', area: 'Area under a curve', surface: 'Surface z = f(x, y)', implicit3: 'Implicit surface',
  curve3: '3D curve', psurface: 'Parametric surface',
};

/** Reads one row of text. Never throws: problems come back as { ok: false, error }. */
export function parseRow(input: string): ParsedRow {
  try {
    const trimmed = String(input ?? '').trim();
    if (!trimmed) return { ok: false, error: '' };
    const { text, ranges } = pullRanges(trimmed);
    const pieces = splitTop(text, ';').map((p) => p.trim()).filter(Boolean);
    if (pieces.length === 0) return { ok: false, error: '' };
    if (pieces.length > MAX_ROWS_PARTS) throw new ME.MathError('At most 3 equations can be combined with ";".');

    const drafts = pieces.map((p) => draftOne(p, ranges));
    const original = pieces.join('; ');

    // ---- a system: where several equations meet
    if (drafts.length > 1) {
      const allowed = ['explicit', 'implicit2', 'surface', 'implicit3'];
      if (drafts.some((d) => !allowed.includes(d.kind))) {
        throw new ME.MathError('Only plain equations can be combined with ";" (for example x^2+y^2=4 ; y=x).');
      }
      const dim: 2 | 3 = drafts.some((d) => d.kind === 'surface' || d.kind === 'implicit3') ? 3 : 2;
      if (dim === 2 && drafts.length > 2) throw new ME.MathError('In 2D, combine at most 2 equations. Use 3D for three.');
      const args = dim === 2 ? ['x', 'y'] : ['x', 'y', 'z'];
      const nodes = drafts.map((d) => {
        const n = (d as any).node as ME.Node;
        if (d.kind === 'explicit') return ME.simplify(minus(sym('y'), n));
        if (d.kind === 'surface') return ME.simplify(minus(sym('z'), n));
        return n;
      });
      const params = collectParams(nodes, args);
      const fns = nodes.map((n) => ME.compile(n, args, params));
      return { ok: true, dim, part: { kind: 'system', dim, fns }, params, setParams: setAll(fns), label: dim === 2 ? 'Where two curves meet' : drafts.length === 2 ? 'Where two surfaces meet' : 'Where three surfaces meet' };
    }

    // ---- a single equation
    const d = drafts[0];
    const nodes = nodesOf(d);
    const args = argsFor(d);
    const params = collectParams(nodes, args);
    if (d.kind === 'ode2') params.push('v0', 'y0');
    const fns = nodes.map((n) => ME.compile(n, args, params.filter((q) => q !== 'y0' && q !== 'v0')));
    const dim: 2 | 3 = ['surface', 'implicit3', 'curve3', 'psurface'].includes(d.kind) ? 3 : 2;
    let part: Part;
    switch (d.kind) {
      case 'explicit': part = { kind: 'explicit', f: fns[0] }; break;
      case 'implicit2': part = { kind: 'implicit2', f: fns[0] }; break;
      case 'param2': part = { kind: 'param2', fx: fns[0], fy: fns[1], t0: d.t[0], t1: d.t[1] }; break;
      case 'polar': part = { kind: 'polar', f: fns[0], t0: d.t[0], t1: d.t[1] }; break;
      case 'ineq2': part = { kind: 'ineq2', f: fns[0], op: d.op }; break;
      case 'ode': part = { kind: 'ode', f: fns[0] }; break;
      case 'ode2': part = { kind: 'ode2', f: fns[0], init: { y0: paramDefault('y0'), v0: paramDefault('v0') } }; break;
      case 'surface': part = { kind: 'surface', f: fns[0] }; break;
      case 'implicit3': part = { kind: 'implicit3', f: fns[0] }; break;
      case 'curve3': part = { kind: 'curve3', fx: fns[0], fy: fns[1], fz: fns[2], t0: d.t[0], t1: d.t[1] }; break;
      case 'psurface': part = { kind: 'psurface', fx: fns[0], fy: fns[1], fz: fns[2], u0: d.u[0], u1: d.u[1], v0: d.v[0], v1: d.v[1] }; break;
      case 'area': {
        const a = ME.compile(nodes[1], []).f(), b = ME.compile(nodes[2], []).f();
        if (!Number.isFinite(a) || !Number.isFinite(b)) throw new ME.MathError('The limits of the integral must be numbers.');
        part = { kind: 'area', f: fns[0], a, b, value: NaN };
        break;
      }
    }
    const setParams = part.kind === 'ode2'
      ? (values: Record<string, number>) => { fns[0].setParams(values); (part as Extract<Part, { kind: 'ode2' }>).init = { y0: values.y0 ?? paramDefault('y0'), v0: values.v0 ?? paramDefault('v0') }; }
      : setAll(fns);
    const row: ParsedRow = { ok: true, dim, part, params, setParams, label: LABELS[d.kind] };
    // when diff(...) or integral(f, x) was worked out, show what it became
    if (/diff|integral/i.test(original) && d.kind !== 'area') {
      try {
        const before = ME.toString(ME.parse(pieces[0].replace(/^[^=]*=/, '').trim() || pieces[0]));
        const after = ME.toString(nodes[0]);
        if (before !== after) row.derived = after;
      } catch { /* nothing to show */ }
    }
    return row;
  } catch (e: any) {
    if (e instanceof ME.MathError) return { ok: false, error: e.message };
    return { ok: false, error: 'Could not read this equation.' };
  }
}

/** Where a slider starts. Most start at 1; the starting slope of a second-order equation starts at 0. */
const PARAM_DEFAULTS: Record<string, number> = { v0: 0, y0: 1 };
export const paramDefault = (name: string): number => (name in PARAM_DEFAULTS ? PARAM_DEFAULTS[name] : 1);

function collectParams(nodes: ME.Node[], args: string[]): string[] {
  const out = new Set<string>();
  for (const n of nodes) for (const s of ME.freeSymbols(n)) if (!args.includes(s) && !PLOT_VARS.has(s)) out.add(s);
  return [...out].sort();
}
function setAll(fns: Fn[]) {
  return (values: Record<string, number>) => fns.forEach((f) => f.setParams(values));
}

/** Fills in the value of an area row (needs the sliders' current values, so it is separate from parsing). */
export function areaValue(part: Extract<Part, { kind: 'area' }>): number {
  return ME.integrate(part.f.f, part.a, part.b, 600);
}

// ---------------------------------------------------------------- 2D sampling

/** A curve y = f(x) as several polylines ([x0,y0,x1,y1,...]); breaks at gaps and vertical asymptotes. */
export function sampleExplicit(f: (x: number) => number, xmin: number, xmax: number, n: number, ymin: number, ymax: number): number[][] {
  const H = ymax - ymin;
  const lines: number[][] = [];
  let cur: number[] = [];
  let py = NaN;
  const flush = () => { if (cur.length >= 4) lines.push(cur); cur = []; py = NaN; };
  for (let i = 0; i <= n; i++) {
    const x = xmin + ((xmax - xmin) * i) / n;
    const y = f(x);
    if (!Number.isFinite(y) || Math.abs(y) > 1e9) { flush(); continue; }
    if (cur.length && ((Math.sign(py) !== Math.sign(y) && Math.abs(y - py) > H * 1.5) || Math.abs(y - py) > H * 40)) flush();
    cur.push(x, y);
    py = y;
  }
  flush();
  return lines;
}

export function sampleParam2(fx: (t: number) => number, fy: (t: number) => number, t0: number, t1: number, n: number): number[][] {
  const lines: number[][] = [];
  let cur: number[] = [];
  const flush = () => { if (cur.length >= 4) lines.push(cur); cur = []; };
  for (let i = 0; i <= n; i++) {
    const t = t0 + ((t1 - t0) * i) / n;
    const x = fx(t), y = fy(t);
    if (!Number.isFinite(x) || !Number.isFinite(y) || Math.abs(x) > 1e9 || Math.abs(y) > 1e9) { flush(); continue; }
    cur.push(x, y);
  }
  flush();
  return lines;
}

export function samplePolar(f: (th: number) => number, t0: number, t1: number, n: number): number[][] {
  return sampleParam2((t) => f(t) * Math.cos(t), (t) => f(t) * Math.sin(t), t0, t1, n);
}

/** Zero set of f(x, y) as flat segments [x1,y1,x2,y2,...]. */
export function marchingSquares(f: (x: number, y: number) => number, b: Bounds2, nx: number, ny: number): number[] {
  const dx = (b.xmax - b.xmin) / nx, dy = (b.ymax - b.ymin) / ny;
  const row0 = new Float64Array(nx + 1), row1 = new Float64Array(nx + 1);
  for (let i = 0; i <= nx; i++) row0[i] = f(b.xmin + i * dx, b.ymin);
  const segs: number[] = [];
  const lerp = (x0: number, y0: number, v0: number, x1: number, y1: number, v1: number): [number, number] => {
    const t = v0 / (v0 - v1);
    return [x0 + (x1 - x0) * t, y0 + (y1 - y0) * t];
  };
  let a = row0, c = row1;
  for (let j = 0; j < ny; j++) {
    const y0 = b.ymin + j * dy, y1 = y0 + dy;
    for (let i = 0; i <= nx; i++) c[i] = f(b.xmin + i * dx, y1);
    for (let i = 0; i < nx; i++) {
      const v00 = a[i], v10 = a[i + 1], v11 = c[i + 1], v01 = c[i];
      if (!(Number.isFinite(v00) && Number.isFinite(v10) && Number.isFinite(v11) && Number.isFinite(v01))) continue;
      const s00 = v00 > 0, s10 = v10 > 0, s11 = v11 > 0, s01 = v01 > 0;
      if (s00 === s10 && s10 === s11 && s11 === s01) continue;
      const x0 = b.xmin + i * dx, x1 = x0 + dx;
      const B = s00 !== s10 ? lerp(x0, y0, v00, x1, y0, v10) : null;
      const R = s10 !== s11 ? lerp(x1, y0, v10, x1, y1, v11) : null;
      const T = s01 !== s11 ? lerp(x0, y1, v01, x1, y1, v11) : null;
      const L = s00 !== s01 ? lerp(x0, y0, v00, x0, y1, v01) : null;
      const pts = [B, R, T, L].filter(Boolean) as [number, number][];
      if (pts.length === 2) segs.push(pts[0][0], pts[0][1], pts[1][0], pts[1][1]);
      else if (pts.length === 4) {
        const centre = (v00 + v10 + v11 + v01) / 4 > 0;
        if (centre === s00) { segs.push(B![0], B![1], R![0], R![1], T![0], T![1], L![0], L![1]); }
        else { segs.push(B![0], B![1], L![0], L![1], R![0], R![1], T![0], T![1]); }
      }
    }
    [a, c] = [c, a];
  }
  return segs;
}

/** Slope-field ticks for y' = f(x, y). sx / sy are pixels per unit, lenPx the tick length in pixels. */
export function slopeSegments(f: (x: number, y: number) => number, b: Bounds2, nx: number, ny: number, sx: number, sy: number, lenPx = 14): number[] {
  const out: number[] = [];
  for (let j = 0; j <= ny; j++) {
    for (let i = 0; i <= nx; i++) {
      const x = b.xmin + ((b.xmax - b.xmin) * i) / nx, y = b.ymin + ((b.ymax - b.ymin) * j) / ny;
      const s = f(x, y);
      if (!Number.isFinite(s)) continue;
      const phi = Math.atan2(sy * s, sx);
      const hx = (Math.cos(phi) * lenPx) / 2 / sx, hy = (Math.sin(phi) * lenPx) / 2 / sy;
      out.push(x - hx, y - hy, x + hx, y + hy);
    }
  }
  return out;
}

/** Solution of y' = f(x, y) through (x0, y0), both directions, as one polyline (Runge-Kutta 4). */
export function rk4Path(f: (x: number, y: number) => number, x0: number, y0: number, xmin: number, xmax: number, steps = 600): number[] {
  const h = (xmax - xmin) / steps;
  const run = (dir: 1 | -1): number[] => {
    const pts: number[] = [];
    let x = x0, y = y0;
    const step = h * dir;
    for (let i = 0; i < steps * 2; i++) {
      if ((dir === 1 && x > xmax) || (dir === -1 && x < xmin)) break;
      const k1 = f(x, y), k2 = f(x + step / 2, y + (step * k1) / 2), k3 = f(x + step / 2, y + (step * k2) / 2), k4 = f(x + step, y + step * k3);
      const ny = y + (step / 6) * (k1 + 2 * k2 + 2 * k3 + k4);
      if (!Number.isFinite(ny) || Math.abs(ny) > 1e6) break;
      x += step;
      y = ny;
      pts.push(x, y);
    }
    return pts;
  };
  const back = run(-1);
  const rev: number[] = [];
  for (let i = back.length - 2; i >= 0; i -= 2) rev.push(back[i], back[i + 1]);
  return [...rev, x0, y0, ...run(1)];
}

/**
 * Solution of y'' = f(x, y, v) with y(0) = y0 and y'(0) = v0 (v stands for y'), both directions, by Runge-Kutta 4.
 * Returns two polylines: y(x) and y'(x).
 */
export function rk4Second(f: (x: number, y: number, v: number) => number, y0: number, v0: number, xmin: number, xmax: number, steps = 1200): { y: number[]; v: number[] } {
  const span = Math.max(xmax, 0) - Math.min(xmin, 0);
  const h = span > 0 ? span / steps : 0.01;
  const run = (dir: 1 | -1) => {
    const ys: number[] = [], vs: number[] = [];
    let x = 0, y = y0, v = v0;
    const st = h * dir;
    for (let i = 0; i < steps * 2; i++) {
      if ((dir === 1 && x > xmax) || (dir === -1 && x < xmin)) break;
      const a1 = f(x, y, v);
      const y2 = y + (st / 2) * v, v2 = v + (st / 2) * a1, a2 = f(x + st / 2, y2, v2);
      const y3 = y + (st / 2) * v2, v3 = v + (st / 2) * a2, a3 = f(x + st / 2, y3, v3);
      const y4 = y + st * v3, v4 = v + st * a3, a4 = f(x + st, y4, v4);
      const ny = y + (st / 6) * (v + 2 * v2 + 2 * v3 + v4);
      const nv = v + (st / 6) * (a1 + 2 * a2 + 2 * a3 + a4);
      if (!Number.isFinite(ny) || !Number.isFinite(nv) || Math.abs(ny) > 1e6 || Math.abs(nv) > 1e6) break;
      x += st; y = ny; v = nv;
      ys.push(x, y); vs.push(x, v);
    }
    return { ys, vs };
  };
  const rev = (a: number[]) => { const o: number[] = []; for (let i = a.length - 2; i >= 0; i -= 2) o.push(a[i], a[i + 1]); return o; };
  const b = run(-1), fw = run(1);
  return { y: [...rev(b.ys), 0, y0, ...fw.ys], v: [...rev(b.vs), 0, v0, ...fw.vs] };
}

/** Does the point satisfy the inequality? (f op 0) */
export const inequalityHolds = (v: number, op: '<' | '<=' | '>' | '>='): boolean =>
  Number.isFinite(v) && (op === '<' ? v < 0 : op === '<=' ? v <= 0 : op === '>' ? v > 0 : v >= 0);

// ---------------------------------------------------------------- 3D sampling

export type Mesh = { positions: Float32Array; indices: Uint32Array };

/** z = f(x, y) on a grid. Triangles that touch a gap or leave the z-range are dropped. */
export function surfaceGrid(f: (x: number, y: number) => number, b: Bounds3, nx: number, ny: number): Mesh {
  const pos = new Float32Array((nx + 1) * (ny + 1) * 3);
  const ok = new Uint8Array((nx + 1) * (ny + 1));
  for (let j = 0; j <= ny; j++) {
    for (let i = 0; i <= nx; i++) {
      const x = b.xmin + ((b.xmax - b.xmin) * i) / nx, y = b.ymin + ((b.ymax - b.ymin) * j) / ny;
      const z = f(x, y);
      const k = j * (nx + 1) + i;
      const good = Number.isFinite(z) && z >= b.zmin && z <= b.zmax;
      ok[k] = good ? 1 : 0;
      pos[k * 3] = x; pos[k * 3 + 1] = y; pos[k * 3 + 2] = good ? z : 0;
    }
  }
  const idx: number[] = [];
  for (let j = 0; j < ny; j++) {
    for (let i = 0; i < nx; i++) {
      const a = j * (nx + 1) + i, bb = a + 1, c = a + nx + 1, d = c + 1;
      if (ok[a] && ok[bb] && ok[c]) idx.push(a, bb, c);
      if (ok[bb] && ok[d] && ok[c]) idx.push(bb, d, c);
    }
  }
  return { positions: pos, indices: Uint32Array.from(idx) };
}

/** (x(u,v), y(u,v), z(u,v)) on a grid. */
export function paramSurface(fx: (u: number, v: number) => number, fy: (u: number, v: number) => number, fz: (u: number, v: number) => number, u0: number, u1: number, v0: number, v1: number, nu: number, nv: number): Mesh {
  const pos = new Float32Array((nu + 1) * (nv + 1) * 3);
  const ok = new Uint8Array((nu + 1) * (nv + 1));
  for (let j = 0; j <= nv; j++) {
    for (let i = 0; i <= nu; i++) {
      const u = u0 + ((u1 - u0) * i) / nu, v = v0 + ((v1 - v0) * j) / nv;
      const x = fx(u, v), y = fy(u, v), z = fz(u, v);
      const k = j * (nu + 1) + i;
      const good = Number.isFinite(x) && Number.isFinite(y) && Number.isFinite(z) && Math.abs(x) < 1e6 && Math.abs(y) < 1e6 && Math.abs(z) < 1e6;
      ok[k] = good ? 1 : 0;
      pos[k * 3] = good ? x : 0; pos[k * 3 + 1] = good ? y : 0; pos[k * 3 + 2] = good ? z : 0;
    }
  }
  const idx: number[] = [];
  for (let j = 0; j < nv; j++) {
    for (let i = 0; i < nu; i++) {
      const a = j * (nu + 1) + i, bb = a + 1, c = a + nu + 1, d = c + 1;
      if (ok[a] && ok[bb] && ok[c]) idx.push(a, bb, c);
      if (ok[bb] && ok[d] && ok[c]) idx.push(bb, d, c);
    }
  }
  return { positions: pos, indices: Uint32Array.from(idx) };
}

export function sampleCurve3(fx: (t: number) => number, fy: (t: number) => number, fz: (t: number) => number, t0: number, t1: number, n: number): number[][] {
  const lines: number[][] = [];
  let cur: number[] = [];
  const flush = () => { if (cur.length >= 6) lines.push(cur); cur = []; };
  for (let i = 0; i <= n; i++) {
    const t = t0 + ((t1 - t0) * i) / n;
    const x = fx(t), y = fy(t), z = fz(t);
    if (![x, y, z].every((v) => Number.isFinite(v) && Math.abs(v) < 1e6)) { flush(); continue; }
    cur.push(x, y, z);
  }
  flush();
  return lines;
}

const CUBE: Array<[number, number, number]> = [[0, 0, 0], [1, 0, 0], [1, 1, 0], [0, 1, 0], [0, 0, 1], [1, 0, 1], [1, 1, 1], [0, 1, 1]];
// Six tetrahedra that share the cube's long diagonal (0 -> 6). The same split in every cube keeps neighbours matching.
const TETS = [[0, 1, 2, 6], [0, 1, 5, 6], [0, 3, 2, 6], [0, 3, 7, 6], [0, 4, 5, 6], [0, 4, 7, 6]];

/**
 * Surface f(x, y, z) = 0 (marching tetrahedra). Inside is f < 0. Triangles are shared between neighbours and
 * wound consistently (facing the f > 0 side), so smooth shading works.
 */
export function marchingTets(f: (x: number, y: number, z: number) => number, b: Bounds3, nx: number, ny: number, nz: number): Mesh {
  const sx = nx + 1, sy = ny + 1, sz = nz + 1;
  const total = sx * sy * sz;
  const dx = (b.xmax - b.xmin) / nx, dy = (b.ymax - b.ymin) / ny, dz = (b.zmax - b.zmin) / nz;
  const vals = new Float64Array(total);
  for (let k = 0; k < sz; k++) for (let j = 0; j < sy; j++) for (let i = 0; i < sx; i++) vals[i + sx * (j + sy * k)] = f(b.xmin + i * dx, b.ymin + j * dy, b.zmin + k * dz);

  const pos: number[] = [];
  const idx: number[] = [];
  const cache = new Map<number, number>();
  const coord = (g: number): [number, number, number] => {
    const i = g % sx, j = Math.floor(g / sx) % sy, k = Math.floor(g / (sx * sy));
    return [b.xmin + i * dx, b.ymin + j * dy, b.zmin + k * dz];
  };
  const vertex = (ga: number, gb: number): number => {
    const lo = Math.min(ga, gb), hi = Math.max(ga, gb);
    const key = lo * total + hi;
    const hit = cache.get(key);
    if (hit !== undefined) return hit;
    const va = vals[lo], vb = vals[hi];
    const t = va / (va - vb);
    const pa = coord(lo), pb = coord(hi);
    const n = pos.length / 3;
    pos.push(pa[0] + (pb[0] - pa[0]) * t, pa[1] + (pb[1] - pa[1]) * t, pa[2] + (pb[2] - pa[2]) * t);
    cache.set(key, n);
    return n;
  };
  const tri = (p: number, q: number, r: number, dir: [number, number, number]) => {
    const ax = pos[q * 3] - pos[p * 3], ay = pos[q * 3 + 1] - pos[p * 3 + 1], az = pos[q * 3 + 2] - pos[p * 3 + 2];
    const bx = pos[r * 3] - pos[p * 3], by = pos[r * 3 + 1] - pos[p * 3 + 1], bz = pos[r * 3 + 2] - pos[p * 3 + 2];
    const nxv = ay * bz - az * by, nyv = az * bx - ax * bz, nzv = ax * by - ay * bx;
    if (nxv * dir[0] + nyv * dir[1] + nzv * dir[2] < 0) idx.push(p, r, q);
    else idx.push(p, q, r);
  };

  const gradient = (corner: number[]): [number, number, number] => {
    const p0 = coord(corner[0]), v0 = vals[corner[0]];
    const e = [1, 2, 3].map((q) => { const p = coord(corner[q]); return [p[0] - p0[0], p[1] - p0[1], p[2] - p0[2], vals[corner[q]] - v0]; });
    const det = (a: number[], b: number[], c: number[]) => a[0] * (b[1] * c[2] - b[2] * c[1]) - a[1] * (b[0] * c[2] - b[2] * c[0]) + a[2] * (b[0] * c[1] - b[1] * c[0]);
    const D = det(e[0], e[1], e[2]);
    if (Math.abs(D) < 1e-300) return [0, 0, 0];
    const col = (k: number) => {
      const m = e.map((r) => r.slice());
      m.forEach((r, i) => { r[k] = e[i][3]; });
      return det(m[0], m[1], m[2]) / D;
    };
    return [col(0), col(1), col(2)];
  };
  const g = new Array<number>(8);
  const ins: number[] = [], out: number[] = [];
  for (let k = 0; k < nz; k++) {
    for (let j = 0; j < ny; j++) {
      for (let i = 0; i < nx; i++) {
        for (let c = 0; c < 8; c++) g[c] = i + CUBE[c][0] + sx * (j + CUBE[c][1] + sy * (k + CUBE[c][2]));
        // quick skip: all corners on one side
        let neg = 0, pos0 = 0, bad = false;
        for (let c = 0; c < 8; c++) { const v = vals[g[c]]; if (!Number.isFinite(v)) { bad = true; break; } if (v < 0) neg++; else pos0++; }
        if (bad || neg === 0 || pos0 === 0) continue;
        for (const tet of TETS) {
          ins.length = 0; out.length = 0;
          for (const c of tet) (vals[g[c]] < 0 ? ins : out).push(g[c]);
          if (!ins.length || !out.length) continue;
          // which way is "outside"? the direction in which f grows inside this tetrahedron (exact for the linear blend)
          const dir = gradient(tet.map((c) => g[c]));
          if (ins.length === 1) tri(vertex(ins[0], out[0]), vertex(ins[0], out[1]), vertex(ins[0], out[2]), dir);
          else if (out.length === 1) tri(vertex(out[0], ins[0]), vertex(out[0], ins[1]), vertex(out[0], ins[2]), dir);
          else {
            const p0 = vertex(ins[0], out[0]), p1 = vertex(ins[0], out[1]), p2 = vertex(ins[1], out[1]), p3 = vertex(ins[1], out[0]);
            tri(p0, p1, p2, dir);
            tri(p0, p2, p3, dir);
          }
        }
      }
    }
  }
  return { positions: Float32Array.from(pos), indices: Uint32Array.from(idx) };
}

/** Total area of a mesh (used by the tests and by the info line). */
export function meshArea(m: Mesh): number {
  let area = 0;
  const p = m.positions;
  for (let i = 0; i < m.indices.length; i += 3) {
    const a = m.indices[i] * 3, b = m.indices[i + 1] * 3, c = m.indices[i + 2] * 3;
    const ux = p[b] - p[a], uy = p[b + 1] - p[a + 1], uz = p[b + 2] - p[a + 2];
    const vx = p[c] - p[a], vy = p[c + 1] - p[a + 1], vz = p[c + 2] - p[a + 2];
    area += 0.5 * Math.hypot(uy * vz - uz * vy, uz * vx - ux * vz, ux * vy - uy * vx);
  }
  return area;
}

// ---------------------------------------------------------------- systems of equations

/** Newton's method with a finite-difference Jacobian. Returns null when it does not settle. */
export function newton(fns: Array<(...a: number[]) => number>, start: number[], iters = 40): number[] | null {
  const n = start.length;
  if (fns.length !== n) return null;
  let x = start.slice();
  for (let it = 0; it < iters; it++) {
    const F = fns.map((f) => f(...x));
    if (F.some((v) => !Number.isFinite(v))) return null;
    const res = Math.max(...F.map(Math.abs));
    if (res < 1e-11) return x;
    const J: number[][] = Array.from({ length: n }, () => new Array(n).fill(0));
    for (let c = 0; c < n; c++) {
      const h = 1e-6 * (1 + Math.abs(x[c]));
      const xp = x.slice(), xm = x.slice();
      xp[c] += h; xm[c] -= h;
      for (let r = 0; r < n; r++) J[r][c] = (fns[r](...xp) - fns[r](...xm)) / (2 * h);
    }
    const d = solveLinear(J, F.map((v) => -v));
    if (!d) return null;
    x = x.map((v, i) => v + d[i]);
    if (x.some((v) => !Number.isFinite(v))) return null;
  }
  const F = fns.map((f) => f(...x));
  return Math.max(...F.map(Math.abs)) < 1e-7 ? x : null;
}

function solveLinear(A: number[][], b: number[]): number[] | null {
  const n = b.length;
  const M = A.map((row, i) => [...row, b[i]]);
  for (let c = 0; c < n; c++) {
    let p = c;
    for (let r = c + 1; r < n; r++) if (Math.abs(M[r][c]) > Math.abs(M[p][c])) p = r;
    if (Math.abs(M[p][c]) < 1e-14) return null;
    [M[c], M[p]] = [M[p], M[c]];
    for (let r = c + 1; r < n; r++) {
      const k = M[r][c] / M[c][c];
      for (let q = c; q <= n; q++) M[r][q] -= k * M[c][q];
    }
  }
  const x = new Array<number>(n).fill(0);
  for (let r = n - 1; r >= 0; r--) {
    let s = M[r][n];
    for (let q = r + 1; q < n; q++) s -= M[r][q] * x[q];
    x[r] = s / M[r][r];
  }
  return x;
}

const roughlySame = (a: number[], b: number[]) => a.every((v, i) => Math.abs(v - b[i]) < 1e-4 * (1 + Math.abs(v)));

/** Points where two curves in the plane meet, polished with Newton's method. */
export function solve2D(fns: Fn[], b: Bounds2, n = 260): number[][] {
  const [F, G] = fns;
  const segs = marchingSquares(F.f as any, b, n, n);
  const found: number[][] = [];
  const pad = 1e-6 * (b.xmax - b.xmin);
  for (let i = 0; i < segs.length; i += 4) {
    const g1 = G.f(segs[i], segs[i + 1]), g2 = G.f(segs[i + 2], segs[i + 3]);
    if (!Number.isFinite(g1) || !Number.isFinite(g2) || (g1 > 0) === (g2 > 0)) continue;
    const t = g1 / (g1 - g2);
    const start = [segs[i] + (segs[i + 2] - segs[i]) * t, segs[i + 1] + (segs[i + 3] - segs[i + 1]) * t];
    const sol = newton([F.f as any, G.f as any], start);
    const p = sol || start;
    if (p[0] < b.xmin - pad || p[0] > b.xmax + pad || p[1] < b.ymin - pad || p[1] > b.ymax + pad) continue;
    if (!found.some((q) => roughlySame(q, p))) found.push(p);
    if (found.length >= 60) break;
  }
  return found;
}

/** Curve where two surfaces meet, as flat segments [x1,y1,z1,x2,y2,z2,...]. */
export function intersectCurve(fns: Fn[], b: Bounds3, n = 44): { segments: number[]; mesh: Mesh } {
  const [F, G] = fns;
  const mesh = marchingTets(F.f as any, b, n, n, n);
  const p = mesh.positions;
  const gv: number[] = [];
  for (let i = 0; i < p.length; i += 3) gv.push(G.f(p[i], p[i + 1], p[i + 2]));
  const segments: number[] = [];
  const cross = (a: number, c: number): number[] | null => {
    const ga = gv[a], gc = gv[c];
    if (!Number.isFinite(ga) || !Number.isFinite(gc) || (ga > 0) === (gc > 0)) return null;
    const t = ga / (ga - gc);
    return [p[a * 3] + (p[c * 3] - p[a * 3]) * t, p[a * 3 + 1] + (p[c * 3 + 1] - p[a * 3 + 1]) * t, p[a * 3 + 2] + (p[c * 3 + 2] - p[a * 3 + 2]) * t];
  };
  for (let i = 0; i < mesh.indices.length; i += 3) {
    const a = mesh.indices[i], c = mesh.indices[i + 1], d = mesh.indices[i + 2];
    const pts = [cross(a, c), cross(c, d), cross(d, a)].filter(Boolean) as number[][];
    if (pts.length === 2) segments.push(...pts[0], ...pts[1]);
  }
  return { segments, mesh };
}

/** Points where three surfaces meet. */
export function solve3D(fns: Fn[], b: Bounds3, n = 44): number[][] {
  const { segments } = intersectCurve(fns.slice(0, 2), b, n);
  const H = fns[2];
  const found: number[][] = [];
  const padX = 1e-6 * (b.xmax - b.xmin);
  for (let i = 0; i < segments.length; i += 6) {
    const h1 = H.f(segments[i], segments[i + 1], segments[i + 2]), h2 = H.f(segments[i + 3], segments[i + 4], segments[i + 5]);
    if (!Number.isFinite(h1) || !Number.isFinite(h2) || (h1 > 0) === (h2 > 0)) continue;
    const t = h1 / (h1 - h2);
    const start = [0, 1, 2].map((k) => segments[i + k] + (segments[i + 3 + k] - segments[i + k]) * t);
    const sol = newton(fns.map((f) => f.f as any), start);
    const q = sol || start;
    if (q[0] < b.xmin - padX || q[0] > b.xmax + padX || q[1] < b.ymin - padX || q[1] > b.ymax + padX || q[2] < b.zmin - padX || q[2] > b.zmax + padX) continue;
    if (!found.some((r) => roughlySame(r, q))) found.push(q);
    if (found.length >= 60) break;
  }
  return found;
}

// ---------------------------------------------------------------- axes

/** About `target` round tick values between min and max (1, 2 or 5 times a power of ten). */
export function niceTicks(min: number, max: number, target = 6): number[] {
  const range = max - min;
  if (!(range > 0) || !Number.isFinite(range)) return [];
  const raw = range / target;
  const pow = Math.pow(10, Math.floor(Math.log10(raw)));
  const frac = raw / pow;
  const step = (frac < 1.5 ? 1 : frac < 3.5 ? 2 : frac < 7.5 ? 5 : 10) * pow;
  const out: number[] = [];
  for (let v = Math.ceil(min / step) * step; v <= max + step * 1e-9; v += step) out.push(Math.abs(v) < step * 1e-9 ? 0 : parseFloat(v.toPrecision(12)));
  return out;
}

export const formatTick = (v: number): string => {
  if (v === 0) return '0';
  const a = Math.abs(v);
  if (a >= 1e5 || a < 1e-3) return v.toExponential(1).replace('+', '').replace('.0e', 'e');
  return String(parseFloat(v.toPrecision(6)));
};
