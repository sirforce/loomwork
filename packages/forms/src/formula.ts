/**
 * Calculation fields: a small, safe arithmetic language (never eval).
 *   {field}  numbers  + - * /  ( )  min(a, b, ...)  max(...)  round(x, places)  abs(x)  ceil(x)  floor(x)
 * Missing or non-numeric field values count as 0. Division by zero yields undefined.
 */
type Tok = { t: 'num'; v: number } | { t: 'ref'; v: string } | { t: 'id'; v: string } | { t: 'op'; v: string };

export const FORMULA_MAX = 500;

const FUNCS = new Map<string, (...a: number[]) => number>([
  ['min', (...a) => Math.min(...a)],
  ['max', (...a) => Math.max(...a)],
  ['abs', (a) => Math.abs(a!)],
  ['ceil', (a) => Math.ceil(a!)],
  ['floor', (a) => Math.floor(a!)],
  [
    'round',
    (a, p = 0) => {
      const f = 10 ** Math.max(0, Math.min(10, Math.trunc(p)));
      return Math.round(a! * f) / f;
    },
  ],
]);
export function tokenize(src: string): Tok[] {
  if (src.length > FORMULA_MAX) throw new Error(`Formula longer than ${FORMULA_MAX} characters`);
  const out: Tok[] = [];
  let i = 0;
  while (i < src.length) {
    const c = src[i]!;
    if (/\s/.test(c)) { i++; continue; }
    if (c === '{') {
      const end = src.indexOf('}', i);
      if (end < 0) throw new Error('Unclosed {');
      out.push({ t: 'ref', v: src.slice(i + 1, end).trim() });
      i = end + 1;
      continue;
    }
    const n = /^\d+(\.\d+)?/.exec(src.slice(i));
    if (n) { out.push({ t: 'num', v: Number(n[0]) }); i += n[0].length; continue; }
    const id = /^[a-z]+/i.exec(src.slice(i));
    if (id) { out.push({ t: 'id', v: id[0].toLowerCase() }); i += id[0].length; continue; }
    if ('+-*/(),'.includes(c)) { out.push({ t: 'op', v: c }); i++; continue; }
    throw new Error(`Unexpected "${c}"`);
  }
  return out;
}

/** Field keys a formula refers to. */
export function formulaRefs(src: string): string[] {
  return tokenize(src).filter((t) => t.t === 'ref').map((t) => t.v);
}

export function parseFormula(src: string): (values: Record<string, unknown>) => number {
  const toks = tokenize(src);
  let p = 0;
  const peek = () => toks[p];
  const eat = (v: string) => {
    const t = toks[p];
    if (!t || t.t !== 'op' || t.v !== v) throw new Error(`Expected "${v}"`);
    p++;
  };
  type Node = (vals: Record<string, unknown>) => number;
  const expr = (): Node => {
    let left = term();
    while (peek()?.t === 'op' && (peek()!.v === '+' || peek()!.v === '-')) {
      const op = toks[p++]!.v;
      const right = term();
      const l = left;
      left = op === '+' ? (x) => l(x) + right(x) : (x) => l(x) - right(x);
    }
    return left;
  };
  const term = (): Node => {
    let left = unary();
    while (peek()?.t === 'op' && (peek()!.v === '*' || peek()!.v === '/')) {
      const op = toks[p++]!.v;
      const right = unary();
      const l = left;
      left = op === '*' ? (x) => l(x) * right(x) : (x) => l(x) / right(x);
    }
    return left;
  };
  const unary = (): Node => {
    if (peek()?.t === 'op' && peek()!.v === '-') { p++; const inner = unary(); return (x) => -inner(x); }
    return primary();
  };
  const primary = (): Node => {
    const t = toks[p++];
    if (!t) throw new Error('Unexpected end of formula');
    if (t.t === 'num') return () => t.v;
    if (t.t === 'ref') {
      return (vals) => {
        const v = vals[t.v];
        const n = typeof v === 'number' ? v : typeof v === 'string' ? Number(v) : Array.isArray(v) ? v.length : typeof v === 'boolean' ? Number(v) : 0;
        return Number.isFinite(n) ? n : 0;
      };
    }
    if (t.t === 'id') {
      const fn = FUNCS.get(t.v);
      if (!fn) throw new Error(`Unknown function "${t.v}"`);
      eat('(');
      const args: Node[] = [];
      if (!(peek()?.t === 'op' && peek()!.v === ')')) {
        args.push(expr());
        while (peek()?.t === 'op' && peek()!.v === ',') { p++; args.push(expr()); }
      }
      eat(')');
      return (x) => fn(...args.map((a) => a(x)));
    }
    if (t.v === '(') { const inner = expr(); eat(')'); return inner; }
    throw new Error(`Unexpected "${t.v}"`);
  };
  const node = expr();
  if (p !== toks.length) throw new Error('Unexpected input after formula');
  return node;
}

/** Evaluate a formula; undefined when it is invalid or the result is not finite. */
export function calculate(src: string, values: Record<string, unknown>, decimals = 2): number | undefined {
  try {
    const n = parseFormula(src)(values);
    if (!Number.isFinite(n)) return undefined;
    const f = 10 ** Math.max(0, Math.min(10, decimals));
    return Math.round(n * f) / f;
  } catch {
    return undefined;
  }
}
