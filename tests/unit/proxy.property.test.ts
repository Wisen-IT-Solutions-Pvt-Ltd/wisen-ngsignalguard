import fc from 'fast-check';
import { describe, expect, it } from 'vitest';
import { immutableSignal, snapshot, unguard } from 'wisen-ngsignalguard';
import { guarded } from '../helpers';

const SYM = Symbol.for('sym');
const key = fc.constantFrom<PropertyKey>('a', 'b', 'c', 'list', SYM);

/** Object graphs with nesting, arrays, holes, symbols, shared references and cycles. */
const graph = fc
  .record({
    tree: fc.letrec<{ node: unknown }>((tie) => ({
      node: fc.oneof(
        { depthSize: 'small', withCrossShrink: true },
        fc.oneof(fc.integer(), fc.string(), fc.boolean(), fc.constant(null), fc.constant(undefined)),
        fc.array(fc.oneof(tie('node'), fc.constant(SYM)), { maxLength: 5 }).map((a) => {
          const out = new Array<unknown>(a.length);
          a.forEach((v, i) => { if (v !== SYM) out[i] = v; });
          return out;
        }),
        fc.array(fc.tuple(key, tie('node')), { maxLength: 5 })
          // Vitest cannot compare `undefined` values under symbol keys.
          .map((e) => Object.fromEntries(e.filter(([k, v]) => k !== SYM || v !== undefined))),
      ),
    })).node,
    share: fc.boolean(),
    cycle: fc.boolean(),
  })
  .map(({ tree, share, cycle }) => {
    const root: Record<PropertyKey, unknown> = { tree, other: { n: 1 }, list: [1, 2, 3] };
    if (share) root['shared'] = tree;
    if (cycle) (root['other'] as Record<string, unknown>)['up'] = root;
    return root;
  });

const step = fc.record({
  path: fc.array(fc.nat(6), { maxLength: 4 }),
  op: fc.constantFrom('set', 'delete', 'define', 'push', 'pop', 'shift', 'unshift', 'splice', 'reverse', 'sort', 'fill', 'length', 'index'),
  key,
  value: fc.oneof(fc.integer(), fc.constant('text'), fc.constant({ fresh: 1 })),
});
type Step = typeof step extends fc.Arbitrary<infer S> ? S : never;

function run(root: object, { path, op, key: k, value }: Step): unknown {
  let at = root as Record<PropertyKey, unknown>;
  for (const n of path) {
    const next = Reflect.ownKeys(at).map((x) => at[x]).filter((v): v is Record<PropertyKey, unknown> => typeof v === 'object' && v !== null);
    if (!next.length) break;
    at = next[n % next.length]!;
  }
  try {
    if (Array.isArray(at)) {
      const a = at as unknown[];
      switch (op) {
        case 'push': return a.push(value);
        case 'pop': return a.pop();
        case 'shift': return a.shift();
        case 'unshift': return a.unshift(value);
        case 'splice': return a.splice(1, 1, value);
        case 'reverse': return void a.reverse();
        case 'sort': return void a.sort((x, y) => String(typeof x).localeCompare(typeof y));
        case 'fill': return void a.fill(value);
        case 'length': return (a.length = 1);
        default: return void (a[2] = value);
      }
    }
    switch (op) {
      case 'delete': return delete at[k];
      case 'define': return void Object.defineProperty(at, k, { value, configurable: true, enumerable: true, writable: true });
      default: return void (at[k] = value);
    }
  } catch (e) {
    return (e as Error).constructor.name;
  }
}

describe('proxy correctness (property based)', () => {
  it('warn mode behaves exactly like the plain object', () => {
    fc.assert(
      fc.property(graph, fc.array(step, { maxLength: 8 }), (g, steps) => {
        const plain = snapshot(g);
        const { state, seen } = guarded(snapshot(g));
        for (const s of steps) {
          const expected = run(plain, s);
          expect(snapshot(run(state(), s))).toEqual(expected);
        }
        expect(snapshot(state())).toStrictEqual(plain);
        for (const d of seen) expect(d.path === undefined || d.path.startsWith('$')).toBe(true);
      }),
      { numRuns: 400 },
    );
  });

  it('throw mode never changes state', () => {
    fc.assert(
      fc.property(graph, fc.array(step, { maxLength: 6 }), (g, steps) => {
        const { state } = guarded(g, { mode: 'throw' });
        const before = snapshot(g);
        for (const s of steps) run(state(), s);
        expect(g).toStrictEqual(before);
      }),
      { numRuns: 400 },
    );
  });

  it('reads are stable and respect every proxy invariant', () => {
    const walk = (v: unknown, visit: (o: object) => void, seen = new Set<object>()) => {
      if (typeof v !== 'object' || v === null || seen.has(v)) return;
      seen.add(v);
      visit(v);
      for (const k of Reflect.ownKeys(v)) walk((v as Record<PropertyKey, unknown>)[k], visit, seen);
    };
    fc.assert(
      fc.property(graph, fc.constantFrom('none', 'freeze', 'seal', 'prevent'), (g, lock) => {
        walk(g, (o) => { if (lock === 'freeze') Object.freeze(o); if (lock === 'seal') Object.seal(o); if (lock === 'prevent') Object.preventExtensions(o); });
        const { state } = guarded(g);
        walk(state(), (o) => {
          const raw = unguard(o);
          expect(Reflect.ownKeys(o)).toEqual(Reflect.ownKeys(raw));
          expect(Object.isExtensible(o)).toBe(Object.isExtensible(raw));
          // Compared with a bare proxy: V8 wrongly calls an empty sealed array frozen.
          expect(Object.isFrozen(o)).toBe(Object.isFrozen(new Proxy(raw, {})));
          for (const k of Reflect.ownKeys(o)) {
            const a = (o as Record<PropertyKey, unknown>)[k];
            expect(Object.is(a, (o as Record<PropertyKey, unknown>)[k])).toBe(true);
            expect(unguard(a)).toBe((raw as Record<PropertyKey, unknown>)[k]);
            expect(Reflect.getOwnPropertyDescriptor(o, k)).toEqual(Reflect.getOwnPropertyDescriptor(raw, k));
          }
        });
      }),
      { numRuns: 300 },
    );
  });

  it('immutableSignal freezes everything and equals its source', () => {
    fc.assert(
      fc.property(graph, (g) => {
        const s = immutableSignal(g);
        expect(s()).toStrictEqual(g);
        const seen = new Set<object>();
        const check = (v: unknown): void => {
          if (typeof v !== 'object' || v === null || seen.has(v)) return;
          seen.add(v);
          expect(Object.isFrozen(v)).toBe(true);
          for (const k of Reflect.ownKeys(v)) check((v as Record<PropertyKey, unknown>)[k]);
        };
        check(s());
      }),
      { numRuns: 200 },
    );
  });
});
