/**
 * Maths expressions for the Math lab: reads text such as "2x*sin(x^2)", differentiates it symbolically,
 * integrates the common cases, and turns it into a fast JavaScript function for plotting.
 * No libraries and no React, so it can be tested on its own. Everything is real-valued (no complex numbers).
 */

export class MathError extends Error {}

export type Node =
  | { t: 'num'; v: number; name?: string }
  | { t: 'sym'; n: string }
  | { t: 'neg'; a: Node }
  | { t: 'bin'; op: '+' | '-' | '*' | '/' | '^'; a: Node; b: Node }
  | { t: 'fn'; n: string; args: Node[] }
  | { t: 'diff'; e: Node; v: string; order: number }
  | { t: 'int'; e: Node; v: string; a?: Node; b?: Node }
  | { t: 'sum'; e: Node; v: string; a: Node; b: Node };

const num = (v: number, name?: string): Node => (name ? { t: 'num', v, name } : { t: 'num', v });
const sym = (n: string): Node => ({ t: 'sym', n });
const bin = (op: '+' | '-' | '*' | '/' | '^', a: Node, b: Node): Node => ({ t: 'bin', op, a, b });
const neg = (a: Node): Node => ({ t: 'neg', a });
const fn = (n: string, ...args: Node[]): Node => ({ t: 'fn', n, args });

// ---------------------------------------------------------------- functions and constants

const FN_ARITY: Record<string, [number, number]> = {
  sin: [1, 1], cos: [1, 1], tan: [1, 1], sec: [1, 1], csc: [1, 1], cot: [1, 1],
  asin: [1, 1], acos: [1, 1], atan: [1, 1], sinh: [1, 1], cosh: [1, 1], tanh: [1, 1],
  sqrt: [1, 1], cbrt: [1, 1], abs: [1, 1], exp: [1, 1], ln: [1, 1], log10: [1, 1], log2: [1, 1],
  log: [1, 2], floor: [1, 1], ceil: [1, 1], round: [1, 1], sign: [1, 1],
  min: [2, 2], max: [2, 2], atan2: [2, 2], pow: [2, 2], mod: [2, 2],
};
const ALIASES: Record<string, string> = { arcsin: 'asin', arccos: 'acos', arctan: 'atan', ln: 'ln', lg: 'log10', sgn: 'sign', tg: 'tan' };
const CONSTS: Record<string, number> = { pi: Math.PI, tau: 2 * Math.PI, e: Math.E };

const MATH: Record<string, (...a: number[]) => number> = {
  sin: Math.sin, cos: Math.cos, tan: Math.tan,
  sec: (x) => 1 / Math.cos(x), csc: (x) => 1 / Math.sin(x), cot: (x) => 1 / Math.tan(x),
  asin: Math.asin, acos: Math.acos, atan: Math.atan, sinh: Math.sinh, cosh: Math.cosh, tanh: Math.tanh,
  sqrt: Math.sqrt, cbrt: Math.cbrt, abs: Math.abs, exp: Math.exp, ln: Math.log, log10: Math.log10, log2: Math.log2,
  log: (x, b?: number) => (b === undefined ? Math.log10(x) : Math.log(x) / Math.log(b)),
  floor: Math.floor, ceil: Math.ceil, round: Math.round, sign: Math.sign,
  min: Math.min, max: Math.max, atan2: Math.atan2,
  pow: (a, b) => realPow(a, b),
  mod: (a, b) => ((a % b) + b) % b,
};

/** x^y that also gives the real answer for things like (-8)^(1/3). */
export function realPow(a: number, b: number): number {
  if (a >= 0 || Number.isInteger(b)) return Math.pow(a, b);
  for (const q of [3, 5, 7, 9]) {
    const p = b * q;
    if (Math.abs(p - Math.round(p)) < 1e-9) return Math.pow(-a, b) * (Math.round(p) % 2 === 0 ? 1 : -1);
  }
  return NaN;
}

/** Simpson's rule. Returns NaN when the integrand is not finite somewhere. */
export function integrate(f: (x: number) => number, a: number, b: number, n = 240): number {
  if (!Number.isFinite(a) || !Number.isFinite(b)) return NaN;
  if (a === b) return 0;
  const m = n % 2 === 0 ? n : n + 1;
  const h = (b - a) / m;
  let s = f(a) + f(b);
  for (let i = 1; i < m; i++) s += f(a + i * h) * (i % 2 === 0 ? 2 : 4);
  const r = (s * h) / 3;
  return Number.isFinite(r) ? r : NaN;
}

function sumLoop(f: (k: number) => number, a: number, b: number): number {
  const lo = Math.ceil(a - 1e-9), hi = Math.floor(b + 1e-9);
  if (!Number.isFinite(lo) || !Number.isFinite(hi) || hi - lo > 200000) return NaN;
  let s = 0;
  for (let k = lo; k <= hi; k++) s += f(k);
  return s;
}

// ---------------------------------------------------------------- reading text

type Tok = { k: 'num' | 'id' | 'op' | 'end'; s: string; v?: number; pos: number; spaceBefore: boolean };

function tokenize(src: string): Tok[] {
  const text = src
    .replace(/π/g, ' pi ')
    .replace(/θ/g, ' theta ')
    .replace(/×|·|⋅/g, '*')
    .replace(/÷/g, '/')
    .replace(/−/g, '-')
    .replace(/²/g, '^2')
    .replace(/³/g, '^3')
    .replace(/√/g, ' sqrt ');
  const out: Tok[] = [];
  let i = 0;
  while (i < text.length) {
    const c = text[i];
    if (c === ' ' || c === '\t' || c === '\n') { i++; continue; }
    const spaceBefore = i > 0 && /\s/.test(text[i - 1]);
    if (/[0-9.]/.test(c)) {
      let j = i;
      while (j < text.length && /[0-9]/.test(text[j])) j++;
      if (text[j] === '.') { j++; while (j < text.length && /[0-9]/.test(text[j])) j++; }
      // exponent: 1e-3 (only when digits follow, so "2e" still means 2*e)
      const m = /^[eE][+-]?[0-9]+/.exec(text.slice(j));
      if (m) j += m[0].length;
      const s = text.slice(i, j);
      const v = Number(s);
      if (!Number.isFinite(v)) throw new MathError(`"${s}" is not a number.`);
      out.push({ k: 'num', s, v, pos: i, spaceBefore });
      i = j;
    } else if (/[A-Za-z_]/.test(c)) {
      let j = i;
      while (j < text.length && /[A-Za-z_]/.test(text[j])) j++;
      // names that end in a digit: atan2, log10, log2
      const withDigits = /^(atan2|log10|log2)/i.exec(text.slice(i, j) + text.slice(j, j + 2));
      if (withDigits && withDigits[0].length > j - i && /^[0-9]+$/.test(withDigits[0].slice(j - i))) j = i + withDigits[0].length;
      out.push({ k: 'id', s: text.slice(i, j), pos: i, spaceBefore });
      i = j;
    } else if ('+-*/^(),'.includes(c)) {
      out.push({ k: 'op', s: c, pos: i, spaceBefore });
      i++;
    } else if (c === '[' || c === '{') {
      out.push({ k: 'op', s: '(', pos: i, spaceBefore }); i++;
    } else if (c === ']' || c === '}') {
      out.push({ k: 'op', s: ')', pos: i, spaceBefore }); i++;
    } else {
      throw new MathError(`Unexpected "${c}" at position ${i + 1}.`);
    }
  }
  out.push({ k: 'end', s: '', pos: text.length, spaceBefore: false });
  return out;
}

class Parser {
  private i = 0;
  constructor(private toks: Tok[]) {}
  private get cur() { return this.toks[this.i]; }
  private next() { return this.toks[this.i++]; }
  private isOp(s: string) { return this.cur.k === 'op' && this.cur.s === s; }

  parseAll(): Node {
    const n = this.expr();
    if (this.cur.k !== 'end') {
      throw new MathError(this.cur.s === ')' ? `Unexpected ")" at position ${this.cur.pos + 1}.` : `Did not expect "${this.cur.s}" at position ${this.cur.pos + 1}.`);
    }
    return n;
  }

  private expr(): Node {
    let a = this.term();
    while (this.isOp('+') || this.isOp('-')) {
      const op = this.next().s as '+' | '-';
      a = bin(op, a, this.term());
    }
    return a;
  }

  private startsPrimary(): boolean {
    const c = this.cur;
    return c.k === 'num' || c.k === 'id' || (c.k === 'op' && c.s === '(');
  }

  private term(): Node {
    let a = this.unary();
    for (;;) {
      if (this.isOp('*') || this.isOp('/')) {
        const op = this.next().s as '*' | '/';
        a = bin(op, a, this.unary());
      } else if (this.startsPrimary()) {
        a = bin('*', a, this.power()); // implicit multiplication: 2x, 3(x+1), x sin(x)
      } else break;
    }
    return a;
  }

  private unary(): Node {
    if (this.isOp('-')) { this.next(); return neg(this.unary()); }
    if (this.isOp('+')) { this.next(); return this.unary(); }
    return this.power();
  }

  private power(): Node {
    const base = this.primary();
    if (this.isOp('^')) {
      this.next();
      // right-associative, and the exponent may carry a sign: x^-2
      const exp = this.isOp('-') ? (this.next(), neg(this.powerOperand())) : this.isOp('+') ? (this.next(), this.powerOperand()) : this.powerOperand();
      return bin('^', base, exp);
    }
    return base;
  }
  private powerOperand(): Node {
    return this.power();
  }

  private args(): Node[] {
    const list: Node[] = [];
    if (this.isOp(')')) { this.next(); return list; }
    for (;;) {
      list.push(this.expr());
      if (this.isOp(',')) { this.next(); continue; }
      if (this.isOp(')')) { this.next(); return list; }
      throw new MathError(`Missing ")" near position ${this.cur.pos + 1}.`);
    }
  }

  private primary(): Node {
    const t = this.cur;
    if (t.k === 'num') { this.next(); return num(t.v!); }
    if (t.k === 'op' && t.s === '(') {
      this.next();
      const e = this.expr();
      if (!this.isOp(')')) throw new MathError('Missing ")".');
      this.next();
      return e;
    }
    if (t.k === 'id') {
      this.next();
      return this.identifier(t);
    }
    if (t.k === 'end') throw new MathError('The expression ends too early.');
    throw new MathError(`Did not expect "${t.s}" at position ${t.pos + 1}.`);
  }

  private identifier(t: Tok): Node {
    const raw = t.s;
    const lower = raw.toLowerCase();
    const name = ALIASES[lower] || lower;
    const call = this.isOp('(');

    if (call && (name === 'diff' || name === 'derivative')) return this.special('diff');
    if (call && (name === 'integral' || name === 'int' || name === 'integrate')) return this.special('int');
    if (call && (name === 'sum' || name === 'sigma')) return this.special('sum');

    if (call && name in FN_ARITY) {
      this.next();
      const args = this.args();
      const [lo, hi] = FN_ARITY[name];
      if (args.length < lo || args.length > hi) throw new MathError(`${name}() needs ${lo === hi ? lo : `${lo} or ${hi}`} value(s).`);
      return fn(name, ...args);
    }
    if (call && !(lower in CONSTS) && raw.length > 1) throw new MathError(`Unknown function "${raw}".`);

    if (lower in CONSTS) return num(CONSTS[lower], lower);
    if (lower === 'theta' || lower === 'infinity') return lower === 'theta' ? sym('theta') : num(Infinity, 'inf');
    if (name in FN_ARITY && !call) {
      throw new MathError(`Use brackets after ${name}, for example ${name}(x).`);
    }
    // "sinx" style: a known function followed by one letter
    const m = /^([a-z]+)([a-z])$/.exec(lower);
    const base = m ? ALIASES[m[1]] || m[1] : null;
    if (m && base && base in FN_ARITY && FN_ARITY[base][0] === 1) return fn(base, sym(m[2]));
    // single letters stay as they are; longer unknown words are read as letters multiplied together ("xy", "ab")
    if (raw.length === 1) return sym(raw);
    if (/^[a-z]+$/.test(lower) && lower.length <= 4) {
      let node: Node | null = null;
      for (const ch of lower) {
        const part = ch === 'e' ? num(Math.E, 'e') : sym(ch);
        node = node ? bin('*', node, part) : part;
      }
      return node!;
    }
    throw new MathError(`"${raw}" is not a known name. Variables are single letters such as x, y, z or a parameter like a.`);
  }

  private special(kind: 'diff' | 'int' | 'sum'): Node {
    this.next(); // "("
    const args = this.args();
    const varOf = (n: Node | undefined, what: string): string => {
      if (!n || n.t !== 'sym') throw new MathError(`${what}: the second value must be a variable such as x.`);
      return n.n;
    };
    if (kind === 'diff') {
      if (args.length < 2 || args.length > 3) throw new MathError('diff(expression, x) or diff(expression, x, 2) for the second derivative.');
      const order = args[2] ? (args[2].t === 'num' ? args[2].v : NaN) : 1;
      if (!Number.isInteger(order) || order < 1 || order > 6) throw new MathError('The derivative order must be a whole number from 1 to 6.');
      return { t: 'diff', e: args[0], v: varOf(args[1], 'diff'), order };
    }
    if (kind === 'int') {
      if (args.length === 2) return { t: 'int', e: args[0], v: varOf(args[1], 'integral') };
      if (args.length === 4) return { t: 'int', e: args[0], v: varOf(args[1], 'integral'), a: args[2], b: args[3] };
      throw new MathError('integral(expression, x) for an antiderivative, or integral(expression, x, from, to).');
    }
    if (args.length !== 4) throw new MathError('sum(expression, k, from, to), for example sum(k^2, k, 1, 10).');
    return { t: 'sum', e: args[0], v: varOf(args[1], 'sum'), a: args[2], b: args[3] };
  }
}

export function parse(text: string): Node {
  const src = String(text ?? '').trim();
  if (!src) throw new MathError('Type an expression.');
  if (src.length > 400) throw new MathError('That expression is too long.');
  return new Parser(tokenize(src)).parseAll();
}

// ---------------------------------------------------------------- tree helpers

export function freeSymbols(n: Node, bound: Set<string> = new Set(), out: Set<string> = new Set()): Set<string> {
  switch (n.t) {
    case 'num': break;
    case 'sym': if (!bound.has(n.n)) out.add(n.n); break;
    case 'neg': freeSymbols(n.a, bound, out); break;
    case 'bin': freeSymbols(n.a, bound, out); freeSymbols(n.b, bound, out); break;
    case 'fn': n.args.forEach((a) => freeSymbols(a, bound, out)); break;
    case 'diff': freeSymbols(n.e, bound, out); out.add(n.v); break;
    case 'int': {
      const b2 = new Set(bound); b2.add(n.v);
      freeSymbols(n.e, b2, out);
      if (n.a) freeSymbols(n.a, bound, out);
      if (n.b) freeSymbols(n.b, bound, out);
      break;
    }
    case 'sum': {
      const b2 = new Set(bound); b2.add(n.v);
      freeSymbols(n.e, b2, out);
      freeSymbols(n.a, bound, out);
      freeSymbols(n.b, bound, out);
      break;
    }
  }
  return out;
}
const has = (n: Node, v: string) => freeSymbols(n).has(v);

function subst(n: Node, name: string, by: Node): Node {
  switch (n.t) {
    case 'num': return n;
    case 'sym': return n.n === name ? by : n;
    case 'neg': return neg(subst(n.a, name, by));
    case 'bin': return bin(n.op, subst(n.a, name, by), subst(n.b, name, by));
    case 'fn': return { t: 'fn', n: n.n, args: n.args.map((a) => subst(a, name, by)) };
    case 'diff': return { ...n, e: subst(n.e, name, by) };
    case 'int': return { ...n, e: n.v === name ? n.e : subst(n.e, name, by), a: n.a && subst(n.a, name, by), b: n.b && subst(n.b, name, by) };
    case 'sum': return { ...n, e: n.v === name ? n.e : subst(n.e, name, by), a: subst(n.a, name, by), b: subst(n.b, name, by) };
  }
}

// ---------------------------------------------------------------- simplify

const isNum = (n: Node): n is { t: 'num'; v: number; name?: string } => n.t === 'num';
const isVal = (n: Node, v: number): boolean => n.t === 'num' && n.v === v;

function simplifyOnce(n: Node): Node {
  switch (n.t) {
    case 'num': case 'sym': return n;
    case 'neg': {
      const a = simplifyOnce(n.a);
      if (isNum(a)) return num(-a.v);
      if (a.t === 'neg') return a.a;
      return neg(a);
    }
    case 'fn': {
      const args = n.args.map(simplifyOnce);
      if (n.n === 'ln' && args[0].t === 'num') {
        if (args[0].name === 'e') return num(1);
        if (args[0].v === 1) return num(0);
      }
      return { t: 'fn', n: n.n, args };
    }
    case 'diff': return { ...n, e: simplifyOnce(n.e) };
    case 'int': return { ...n, e: simplifyOnce(n.e), a: n.a && simplifyOnce(n.a), b: n.b && simplifyOnce(n.b) };
    case 'sum': return { ...n, e: simplifyOnce(n.e), a: simplifyOnce(n.a), b: simplifyOnce(n.b) };
    case 'bin': {
      const a = simplifyOnce(n.a), b = simplifyOnce(n.b);
      const op = n.op;
      if (isNum(a) && isNum(b) && !a.name && !b.name) {
        const r = op === '+' ? a.v + b.v : op === '-' ? a.v - b.v : op === '*' ? a.v * b.v : op === '/' ? (b.v === 0 ? NaN : a.v / b.v) : realPow(a.v, b.v);
        if (Number.isFinite(r) && (op !== '^' || Number.isInteger(b.v)) && Math.abs(r) < 1e15) return num(r);
      }
      if (op === '+') {
        if (isVal(a, 0)) return b;
        if (isVal(b, 0)) return a;
        if (b.t === 'neg') return bin('-', a, b.a);
        if (a.t === 'neg') return bin('-', b, a.a);
        return bin('+', a, b);
      }
      if (op === '-') {
        if (isVal(b, 0)) return a;
        if (isVal(a, 0)) return neg(b);
        if (b.t === 'neg') return bin('+', a, b.a);
        if (JSON.stringify(a) === JSON.stringify(b)) return num(0);
        return bin('-', a, b);
      }
      if (op === '*') {
        if (isVal(a, 0) || isVal(b, 0)) return num(0);
        if (isVal(a, 1)) return b;
        if (isVal(b, 1)) return a;
        if (isVal(a, -1)) return neg(b);
        if (isVal(b, -1)) return neg(a);
        if (a.t === 'neg' && b.t === 'neg') return bin('*', a.a, b.a);
        if (a.t === 'neg') return neg(bin('*', a.a, b));
        if (b.t === 'neg') return neg(bin('*', a, b.a));
        if (isNum(b) && !isNum(a)) return bin('*', b, a); // numbers first: 2*x
        if (isNum(a) && !a.name && b.t === 'bin' && b.op === '*' && isNum(b.a) && !b.a.name) return bin('*', num(a.v * b.a.v), b.b);
        if (b.t === 'bin' && b.op === '*' && isNum(b.a) && !isNum(a)) return bin('*', b.a, bin('*', a, b.b)); // a*(2*x) -> 2*(a*x)
        if (JSON.stringify(a) === JSON.stringify(b)) return bin('^', a, num(2));
        return bin('*', a, b);
      }
      if (op === '/') {
        if (isVal(b, 1)) return a;
        if (isVal(a, 0)) return num(0);
        if (a.t === 'neg') return neg(bin('/', a.a, b));
        if (b.t === 'neg') return neg(bin('/', a, b.a));
        if (JSON.stringify(a) === JSON.stringify(b) && !isNum(a)) return num(1);
        return bin('/', a, b);
      }
      // ^
      if (isVal(b, 0)) return num(1);
      if (isVal(b, 1)) return a;
      if (isVal(a, 1)) return num(1);
      if (isVal(a, 0) && isNum(b) && b.v > 0) return num(0);
      if (a.t === 'bin' && a.op === '^' && isNum(a.b) && isNum(b)) return bin('^', a.a, num(a.b.v * b.v));
      return bin('^', a, b);
    }
  }
}

export function simplify(n: Node): Node {
  let cur = n;
  let key = JSON.stringify(cur);
  for (let i = 0; i < 8; i++) {
    const next = simplifyOnce(cur);
    const k = JSON.stringify(next);
    cur = next;
    if (k === key) break;
    key = k;
  }
  return cur;
}

// ---------------------------------------------------------------- showing it again

const PREC = { '+': 1, '-': 1, '*': 2, '/': 2, '^': 4 } as const;

export function toString(n: Node): string {
  const show = (x: Node): { s: string; p: number } => {
    switch (x.t) {
      case 'num': {
        if (x.name === 'inf') return { s: 'infinity', p: 9 };
        if (x.name) return { s: x.name, p: 9 };
        const s = String(parseFloat(x.v.toPrecision(10)));
        return { s, p: x.v < 0 ? 3 : 9 };
      }
      case 'sym': return { s: x.n, p: 9 };
      case 'neg': {
        const a = show(x.a);
        return { s: `-${a.p < 4 ? `(${a.s})` : a.s}`, p: 3 };
      }
      case 'fn': return { s: `${x.n}(${x.args.map((a) => show(a).s).join(', ')})`, p: 9 };
      case 'diff': return { s: `diff(${show(x.e).s}, ${x.v}${x.order > 1 ? `, ${x.order}` : ''})`, p: 9 };
      case 'int': return { s: `integral(${show(x.e).s}, ${x.v}${x.a && x.b ? `, ${show(x.a).s}, ${show(x.b).s}` : ''})`, p: 9 };
      case 'sum': return { s: `sum(${show(x.e).s}, ${x.v}, ${show(x.a).s}, ${show(x.b).s})`, p: 9 };
      case 'bin': {
        const A = show(x.a), B = show(x.b);
        const p = PREC[x.op];
        if (x.op === '^') {
          const left = A.p <= 4 ? `(${A.s})` : A.s;
          const right = B.p < 9 ? `(${B.s})` : B.s;
          return { s: `${left}^${right}`, p: 4 };
        }
        if (x.op === '*' && x.a.t === 'num' && !x.a.name && x.a.v >= 0 && (x.b.t === 'sym' || x.b.t === 'fn' || (x.b.t === 'bin' && x.b.op === '^' && x.b.a.t === 'sym'))) {
          return { s: `${A.s}${B.s}`, p: 2 };
        }
        const l = A.p < p ? `(${A.s})` : A.s;
        const r = B.p < p || (B.p === p && (x.op === '-' || x.op === '/')) ? `(${B.s})` : B.s;
        return { s: `${l}${x.op === '*' ? '*' : x.op === '/' ? '/' : ` ${x.op} `}${r}`, p };
      }
    }
  };
  return show(n).s;
}

// ---------------------------------------------------------------- derivatives

export function diffNode(n: Node, v: string): Node {
  if (!has(n, v)) return num(0);
  const d = (x: Node) => diffNode(x, v);
  switch (n.t) {
    case 'num': return num(0);
    case 'sym': return num(n.n === v ? 1 : 0);
    case 'neg': return neg(d(n.a));
    case 'diff': return diffNode(expandNode(n), v);
    case 'sum': {
      if (has(n.a, v) || has(n.b, v)) throw new MathError('Cannot differentiate a sum whose limits depend on the variable.');
      return { ...n, e: d(n.e) };
    }
    case 'int': {
      if (!n.a || !n.b) throw new MathError('Differentiate after the integral has been worked out.');
      // Leibniz rule: f(b) b' - f(a) a' + integral of df/dv
      const inner = (x: Node) => subst(n.e, n.v, x);
      const parts: Node[] = [];
      const db = d(n.b), da = d(n.a);
      if (!isVal(db, 0)) parts.push(bin('*', inner(n.b), db));
      if (!isVal(da, 0)) parts.push(neg(bin('*', inner(n.a), da)));
      if (has(n.e, v) && n.v !== v) parts.push({ t: 'int', e: d(n.e), v: n.v, a: n.a, b: n.b });
      return parts.length ? parts.reduce((s, p) => bin('+', s, p)) : num(0);
    }
    case 'bin': {
      const { a, b } = n;
      switch (n.op) {
        case '+': return bin('+', d(a), d(b));
        case '-': return bin('-', d(a), d(b));
        case '*': return bin('+', bin('*', d(a), b), bin('*', a, d(b)));
        case '/': return bin('/', bin('-', bin('*', d(a), b), bin('*', a, d(b))), bin('^', b, num(2)));
        case '^': {
          if (!has(b, v)) return bin('*', bin('*', b, bin('^', a, bin('-', b, num(1)))), d(a));
          if (!has(a, v)) return bin('*', bin('*', n, fn('ln', a)), d(b));
          return bin('*', n, bin('+', bin('*', d(b), fn('ln', a)), bin('/', bin('*', b, d(a)), a)));
        }
      }
      break;
    }
    case 'fn': {
      const u = n.args[0];
      const du = d(u);
      const chain = (outer: Node) => bin('*', outer, du);
      switch (n.n) {
        case 'sin': return chain(fn('cos', u));
        case 'cos': return chain(neg(fn('sin', u)));
        case 'tan': return bin('/', du, bin('^', fn('cos', u), num(2)));
        case 'sec': return chain(bin('*', fn('sec', u), fn('tan', u)));
        case 'csc': return chain(neg(bin('*', fn('csc', u), fn('cot', u))));
        case 'cot': return neg(bin('/', du, bin('^', fn('sin', u), num(2))));
        case 'asin': return bin('/', du, fn('sqrt', bin('-', num(1), bin('^', u, num(2)))));
        case 'acos': return neg(bin('/', du, fn('sqrt', bin('-', num(1), bin('^', u, num(2))))));
        case 'atan': return bin('/', du, bin('+', num(1), bin('^', u, num(2))));
        case 'sinh': return chain(fn('cosh', u));
        case 'cosh': return chain(fn('sinh', u));
        case 'tanh': return bin('/', du, bin('^', fn('cosh', u), num(2)));
        case 'sqrt': return bin('/', du, bin('*', num(2), fn('sqrt', u)));
        case 'cbrt': return bin('/', du, bin('*', num(3), bin('^', fn('cbrt', u), num(2))));
        case 'abs': return chain(fn('sign', u));
        case 'exp': return chain(fn('exp', u));
        case 'ln': return bin('/', du, u);
        case 'log10': return bin('/', du, bin('*', u, fn('ln', num(10))));
        case 'log2': return bin('/', du, bin('*', u, fn('ln', num(2))));
        case 'log': {
          if (n.args.length === 1) return bin('/', du, bin('*', u, fn('ln', num(10))));
          return d(bin('/', fn('ln', u), fn('ln', n.args[1])));
        }
        case 'sign': case 'floor': case 'ceil': case 'round': return num(0);
        case 'pow': return d(bin('^', n.args[0], n.args[1]));
        case 'atan2': {
          const y = n.args[0], x = n.args[1];
          return bin('/', bin('-', bin('*', x, d(y)), bin('*', y, d(x))), bin('+', bin('^', x, num(2)), bin('^', y, num(2))));
        }
        default: throw new MathError(`Cannot differentiate ${n.n}().`);
      }
    }
  }
  throw new MathError('Cannot differentiate this expression.');
}

// ---------------------------------------------------------------- antiderivatives (common cases only)

/** Coefficients of a polynomial in v (index = power), or null if the expression is not one. */
function polyCoeffs(n: Node, v: string): Node[] | null {
  const add = (a: Node[], b: Node[]) => {
    const out: Node[] = [];
    for (let i = 0; i < Math.max(a.length, b.length); i++) out.push(simplify(bin('+', a[i] ?? num(0), b[i] ?? num(0))));
    return out;
  };
  const mul = (a: Node[], b: Node[]) => {
    const out: Node[] = Array.from({ length: a.length + b.length - 1 }, () => num(0));
    a.forEach((x, i) => b.forEach((y, j) => { out[i + j] = simplify(bin('+', out[i + j], bin('*', x, y))); }));
    return out;
  };
  const go = (x: Node): Node[] | null => {
    if (!has(x, v)) return [x];
    switch (x.t) {
      case 'sym': return x.n === v ? [num(0), num(1)] : [x];
      case 'neg': { const a = go(x.a); return a && a.map((c) => simplify(neg(c))); }
      case 'bin': {
        if (x.op === '+' || x.op === '-') {
          const a = go(x.a), b = go(x.b);
          if (!a || !b) return null;
          return add(a, x.op === '+' ? b : b.map((c) => simplify(neg(c))));
        }
        if (x.op === '*') { const a = go(x.a), b = go(x.b); return a && b ? mul(a, b) : null; }
        if (x.op === '/') {
          if (has(x.b, v)) return null;
          const a = go(x.a);
          return a && a.map((c) => simplify(bin('/', c, x.b)));
        }
        if (x.op === '^') {
          if (!isNum(x.b) || !Number.isInteger(x.b.v) || x.b.v < 0 || x.b.v > 20) return null;
          const a = go(x.a);
          if (!a) return null;
          let r: Node[] = [num(1)];
          for (let i = 0; i < x.b.v; i++) r = mul(r, a);
          return r;
        }
        return null;
      }
      default: return null;
    }
  };
  return go(n);
}

/** a and b with u = a*v + b, when u is linear in v. */
function linearIn(u: Node, v: string): Node | null {
  if (!has(u, v)) return null;
  const a = simplify(diffNode(u, v));
  return has(a, v) || isVal(a, 0) ? null : a;
}

export function antiderivative(input: Node, v: string): Node | null {
  const e = simplify(input);
  const absLn = (u: Node) => fn('ln', fn('abs', u));
  const div = (a: Node, k: Node) => (isVal(k, 1) ? a : bin('/', a, k));

  if (!has(e, v)) return simplify(bin('*', e, sym(v)));

  // polynomial in v: integrate term by term
  const poly = polyCoeffs(e, v);
  if (poly) {
    let total: Node | null = null;
    poly.forEach((c, i) => {
      if (isVal(c, 0)) return;
      const term = bin('*', bin('/', c, num(i + 1)), bin('^', sym(v), num(i + 1)));
      total = total ? bin('+', total, term) : term;
    });
    return total ? simplify(total) : num(0);
  }

  const rec = (x: Node) => antiderivative(x, v);

  if (e.t === 'neg') { const r = rec(e.a); return r && simplify(neg(r)); }
  if (e.t === 'bin' && (e.op === '+' || e.op === '-')) {
    const a = rec(e.a), b = rec(e.b);
    return a && b ? simplify(bin(e.op, a, b)) : null;
  }
  if (e.t === 'bin' && e.op === '*') {
    if (!has(e.a, v)) { const r = rec(e.b); return r && simplify(bin('*', e.a, r)); }
    if (!has(e.b, v)) { const r = rec(e.a); return r && simplify(bin('*', e.b, r)); }
  }
  if (e.t === 'bin' && e.op === '/') {
    if (!has(e.b, v)) { const r = rec(e.a); return r && simplify(bin('/', r, e.b)); }
    const c = e.a;
    if (!has(c, v)) {
      const den = e.b;
      // c / u^n
      if (den.t === 'bin' && den.op === '^' && isNum(den.b)) {
        const a = linearIn(den.a, v);
        if (a) {
          if (den.b.v === 1) return simplify(bin('*', c, div(absLn(den.a), a)));
          const m = 1 - den.b.v;
          return simplify(bin('*', c, bin('/', bin('^', den.a, num(m)), bin('*', num(m), a))));
        }
      }
      // c / u
      const a = linearIn(den, v);
      if (a) return simplify(bin('*', c, div(absLn(den), a)));
      // c / cos(u)^2
      if (den.t === 'bin' && den.op === '^' && isVal(den.b, 2) && den.a.t === 'fn' && den.a.n === 'cos') {
        const a2 = linearIn(den.a.args[0], v);
        if (a2) return simplify(bin('*', c, div(fn('tan', den.a.args[0]), a2)));
      }
      // c / (k + u^2)   ->  arctangent
      if (den.t === 'bin' && (den.op === '+')) {
        const sq = (x: Node) => x.t === 'bin' && x.op === '^' && isVal(x.b, 2);
        const [s, k] = sq(den.a) ? [den.a, den.b] : sq(den.b) ? [den.b, den.a] : [null, null];
        if (s && k && !has(k, v) && isNum(simplify(k)) && (simplify(k) as any).v > 0) {
          const a = linearIn((s as any).a, v);
          if (a) {
            const kk = (simplify(k) as any).v as number;
            const r = Math.sqrt(kk);
            return simplify(bin('*', bin('/', c, num(r)), div(fn('atan', bin('/', (s as any).a, num(r))), a)));
          }
        }
      }
      // c / sqrt(1 - u^2)
      if (den.t === 'fn' && den.n === 'sqrt' && den.args[0].t === 'bin' && den.args[0].op === '-' && isVal(den.args[0].a, 1)) {
        const sq = den.args[0].b;
        if (sq.t === 'bin' && sq.op === '^' && isVal(sq.b, 2)) {
          const a = linearIn(sq.a, v);
          if (a) return simplify(bin('*', c, div(fn('asin', sq.a), a)));
        }
      }
    }
    return null;
  }
  if (e.t === 'bin' && e.op === '^') {
    // u^n with u linear (n not 0..): includes (2x+1)^3.5 and sqrt-like powers
    if (isNum(e.b) && e.b.v !== -1) {
      const a = linearIn(e.a, v);
      if (a) return simplify(div(bin('/', bin('^', e.a, num(e.b.v + 1)), num(e.b.v + 1)), a));
      // sin(u)^2 and cos(u)^2
      if (e.b.v === 2 && e.a.t === 'fn' && (e.a.n === 'sin' || e.a.n === 'cos')) {
        const u = e.a.args[0];
        const a2 = linearIn(u, v);
        if (a2) {
          const half = bin('/', u, num(2));
          const s2 = bin('/', fn('sin', bin('*', num(2), u)), num(4));
          const r = e.a.n === 'sin' ? bin('-', half, s2) : bin('+', half, s2);
          return simplify(div(r, a2));
        }
      }
    }
    // c^u with a constant base
    if (!has(e.a, v)) {
      const a = linearIn(e.b, v);
      if (a) return simplify(bin('/', e, bin('*', a, fn('ln', e.a))));
    }
    if (isVal(e.b, -1)) { const a = linearIn(e.a, v); if (a) return simplify(div(absLn(e.a), a)); }
    return null;
  }
  if (e.t === 'fn') {
    const u = e.args[0];
    const a = linearIn(u, v);
    if (!a) return null;
    switch (e.n) {
      case 'exp': return simplify(div(e, a));
      case 'sin': return simplify(div(neg(fn('cos', u)), a));
      case 'cos': return simplify(div(fn('sin', u), a));
      case 'tan': return simplify(div(neg(absLn(fn('cos', u))), a));
      case 'sinh': return simplify(div(fn('cosh', u), a));
      case 'cosh': return simplify(div(fn('sinh', u), a));
      case 'sqrt': return simplify(div(bin('*', num(2 / 3), bin('^', u, num(1.5))), a));
      case 'ln': return simplify(div(bin('-', bin('*', u, fn('ln', u)), u), a));
      case 'sec': return simplify(div(absLn(bin('+', fn('sec', u), fn('tan', u))), a));
      default: return null;
    }
  }
  return null;
}

// ---------------------------------------------------------------- expanding diff(...) and integral(f, x)

export function expandNode(n: Node): Node {
  switch (n.t) {
    case 'num': case 'sym': return n;
    case 'neg': return neg(expandNode(n.a));
    case 'bin': return bin(n.op, expandNode(n.a), expandNode(n.b));
    case 'fn': return { t: 'fn', n: n.n, args: n.args.map(expandNode) };
    case 'diff': {
      let cur = expandNode(n.e);
      for (let i = 0; i < n.order; i++) cur = simplify(diffNode(cur, n.v));
      return cur;
    }
    case 'int': {
      const e = expandNode(n.e);
      if (!n.a || !n.b) {
        const r = antiderivative(e, n.v);
        if (!r) throw new MathError('No closed-form antiderivative found for this one. Use integral(f, x, from, to) for the numeric area instead.');
        return r;
      }
      return { t: 'int', e, v: n.v, a: expandNode(n.a), b: expandNode(n.b) };
    }
    case 'sum': return { t: 'sum', e: expandNode(n.e), v: n.v, a: expandNode(n.a), b: expandNode(n.b) };
  }
}

/** Parse + expand + simplify in one step. */
export function prepare(text: string): Node {
  return simplify(expandNode(parse(text)));
}

// ---------------------------------------------------------------- turning it into a fast function

export type Compiled = {
  /** Call with the plot variables in the order given to compile(). */
  f: (...args: number[]) => number;
  /** Sliders: set the value of each parameter by name (missing ones default to 1). */
  setParams: (values: Record<string, number>) => void;
  /** Names of the parameters found in the expression (sorted). */
  params: string[];
};

export function compile(node: Node, args: string[], knownParams?: string[]): Compiled {
  const free = [...freeSymbols(node)].filter((s) => !args.includes(s));
  const params = knownParams ? [...new Set([...knownParams, ...free])].sort() : free.sort();
  const H = { p: params.map(() => 1) as number[] };
  const Q = { pow: realPow, int: integrate, sum: sumLoop };
  let counter = 0;

  const gen = (x: Node, bound: Map<string, string>): string => {
    switch (x.t) {
      case 'num': return Number.isFinite(x.v) ? `(${x.v})` : x.v > 0 ? 'Infinity' : '(-Infinity)';
      case 'sym': {
        const b = bound.get(x.n);
        if (b) return b;
        const ai = args.indexOf(x.n);
        if (ai >= 0) return `a${ai}`;
        const pi = params.indexOf(x.n);
        if (pi >= 0) return `H.p[${pi}]`;
        throw new MathError(`Unknown name "${x.n}".`);
      }
      case 'neg': return `(-${gen(x.a, bound)})`;
      case 'bin': {
        const a = gen(x.a, bound), b = gen(x.b, bound);
        return x.op === '^' ? `Q.pow(${a},${b})` : `(${a}${x.op}${b})`;
      }
      case 'fn': {
        if (!(x.n in MATH)) throw new MathError(`Unknown function "${x.n}".`);
        return `M.${x.n}(${x.args.map((a) => gen(a, bound)).join(',')})`;
      }
      case 'int': {
        if (!x.a || !x.b) throw new MathError('Internal: unexpanded integral.');
        const w = `w${counter++}`;
        const inner = new Map(bound);
        inner.set(x.v, w);
        return `Q.int(function(${w}){return ${gen(x.e, inner)};},${gen(x.a, bound)},${gen(x.b, bound)})`;
      }
      case 'sum': {
        const w = `w${counter++}`;
        const inner = new Map(bound);
        inner.set(x.v, w);
        return `Q.sum(function(${w}){return ${gen(x.e, inner)};},${gen(x.a, bound)},${gen(x.b, bound)})`;
      }
      case 'diff': throw new MathError('Internal: unexpanded derivative.');
    }
  };
  const body = gen(node, new Map());
  const argList = args.map((_, i) => `a${i}`).join(',');
  // The code is built only from our own parsed tree: numbers, whitelisted function names and generated variable names.
  const f = new Function('M', 'Q', 'H', `return function(${argList}){return ${body};};`)(MATH, Q, H) as (...a: number[]) => number;
  return {
    f,
    params,
    setParams: (values) => {
      params.forEach((p, i) => { H.p[i] = Number.isFinite(values[p]) ? values[p] : 1; });
    },
  };
}
