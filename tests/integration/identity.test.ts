import { describe, expect, it } from 'vitest';
import { SignalMutationError, immutableSignal, snapshot, unguard } from 'wisen-ngsignalguard';
import { guarded } from '../helpers';

describe('object identity', () => {
  it('has a documented policy', () => {
    const value = { a: { b: 1 } };
    const { state } = guarded(value);
    expect(Object.is(value, state())).toBe(false);
    expect(unguard(state())).toBe(value);
    expect(unguard(state().a)).toBe(value.a);
    expect(unguard(5)).toBe(5);
    expect(unguard(value)).toBe(value);
    expect(state()).toBe(state());
    const p = state();
    state.set(p);
    expect(state()).toBe(p);
    state.set(value);
    expect(state()).toBe(p);
  });

  it('uses one proxy for a repeated reference', () => {
    const shared = { n: 1 };
    const { state } = guarded({ a: shared, b: shared, list: [shared] });
    expect(state().a).toBe(state().b);
    expect(state().list[0]).toBe(state().a);
  });

  it('reports the most recent path to a repeated reference', () => {
    const shared = { n: 1 };
    const { state, seen } = guarded({ x: { deep: shared }, b: shared });
    state().x.deep.n = 2;
    state().b.n = 3;
    expect(seen.map((d) => d.path)).toEqual(['$.x.deep.n', '$.b.n']);
  });

  it('handles cycles', () => {
    interface Node { n: number; self?: Node; child?: Node; parent?: Node }
    const root: Node = { n: 0 };
    root.self = root;
    root.child = { n: 1, parent: root };
    root.child.child = root.child;
    const { state, seen } = guarded(root);
    expect(state().self!.self!).toBe(state());
    state().child!.parent!.child!.child!.n = 5;
    state().self!.n = 6;
    expect(seen.map((d) => [d.code, d.path])).toEqual([['NSG002', '$.child.n'], ['NSG001', '$.n']]);
    const frozen = immutableSignal(root);
    expect(frozen().child!.parent).toBe(frozen());
  });

  it('never wraps a proxy twice and keeps identity across signals', () => {
    const products = guarded([{ id: 1 }, { id: 2 }], { name: 'products' });
    const selected = guarded(products.state()[0]!, { name: 'selected' });
    expect(selected.state()).toBe(products.state()[0]);
    selected.state().id = 5;
    expect(products.seen[0]).toMatchObject({ signalName: 'products', path: '$[0].id' });
    expect(selected.seen).toEqual([]);
  });

  it('does not let a weaker guard bypass throw mode', () => {
    const weak = guarded({ a: { n: 1 } }, { name: 'weak' });
    const strict = guarded(weak.state(), { name: 'strict', mode: 'throw' });
    expect(strict.codes()).toEqual(['NSG014']);
    expect(strict.state()).not.toBe(weak.state());
    expect(() => (strict.state().a.n = 2)).toThrow(SignalMutationError);
    const nested = guarded({ inner: weak.state().a }, { mode: 'throw' });
    expect(() => (nested.state().inner.n = 2)).toThrow(SignalMutationError);
    const relaxed = guarded(strict.state());
    expect(relaxed.state()).toBe(strict.state());
  });

  it('cannot see mutations through the original reference (documented limitation)', () => {
    const original = { name: 'John' };
    const { state, seen } = guarded(original);
    original.name = 'David';
    expect(state().name).toBe('David');
    expect(seen).toEqual([]);
  });

  it('clone ownership isolates outside references and keeps own values', () => {
    const original = { a: { n: 1 }, b: { n: 1 }, when: new Date(0) };
    const { state, seen } = guarded(original, { ownership: 'clone', rules: { NSG011: 'off' } });
    original.a.n = 99;
    expect(state().a.n).toBe(1);
    expect(state().when).toBe(original.when);
    const { a } = state();
    const extra = { n: 5 };
    state.update((c) => ({ ...c, b: extra }));
    extra.n = 6;
    expect(state().a).toBe(a);
    expect(state().b.n).toBe(5);
    const p = state();
    state.set(state());
    expect(state()).toBe(p);
    state().b.n = 7;
    expect(seen.map((d) => d.code)).toEqual(['NSG005', 'NSG002']);
  });

  it('snapshot() gives plain, mutable data that structured cloning accepts', () => {
    const { state, seen } = guarded({ a: { n: 1 }, list: [{ x: 1 }], [Symbol.for('s')]: 1 });
    state.update((c) => ({ ...c, extra: 1 }));
    expect(() => structuredClone(state())).toThrow();
    const plain = snapshot(state());
    expect(structuredClone(plain)).toMatchObject({ a: { n: 1 }, list: [{ x: 1 }] });
    plain.a.n = 2;
    expect(state().a.n).toBe(1);
    expect(plain[Symbol.for('s') as never]).toBe(1);
    const fromFrozen = snapshot(immutableSignal({ a: [1] })()) as { a: number[] };
    fromFrozen.a.push(2);
    expect(fromFrozen.a).toEqual([1, 2]);
    expect(seen).toEqual([]);
  });
});

describe('proxy invariants and property semantics', () => {
  it('returns exact values for read-only, non-configurable properties', () => {
    const child = { n: 1 };
    const { state } = guarded(Object.freeze({ child, list: Object.freeze([child]) }));
    expect(state().child).toBe(child);
    expect(state().list[0]).toBe(child);
    expect(Object.isFrozen(state())).toBe(true);
    const partial = Object.defineProperty({ ok: { n: 1 } } as { ok: { n: number }; fixed: object }, 'fixed', { value: child });
    const s = guarded(partial);
    expect(s.state().fixed).toBe(child);
    s.state().ok.n = 2;
    expect(s.codes()).toEqual(['NSG002']);
  });

  it('keeps native errors when JavaScript refuses the change', () => {
    const { state, seen } = guarded<{ a: number; b?: number }>(Object.freeze({ a: 1 }));
    expect(() => (state().a = 2)).toThrow(TypeError);
    expect(() => delete (state() as { a?: number }).a).toThrow(TypeError);
    expect(() => Object.defineProperty(state(), 'b', { value: 1 })).toThrow(TypeError);
    const sealed = guarded<{ a: number; b?: number }>(Object.seal({ a: 1 }));
    expect(() => (sealed.state().b = 2)).toThrow(TypeError);
    sealed.state().a = 2;
    const fixed = guarded<{ b?: number }>(Object.preventExtensions({}));
    expect(() => (fixed.state().b = 2)).toThrow(TypeError);
    expect(seen).toEqual([]);
    expect(sealed.codes()).toEqual(['NSG001']);
  });

  it('freezing a guarded value is not a mutation', () => {
    const { state, seen } = guarded({ a: { n: 1 }, b: [1] });
    Object.freeze(state());
    expect(Object.isFrozen(state())).toBe(true);
    expect(state().a.n).toBe(1);
    expect(seen).toEqual([]);
  });

  it('runs getters and setters with the guarded object as this', () => {
    let reads = 0;
    const { state, seen } = guarded({
      _n: 1,
      get n() { reads++; return this._n; },
      set n(v: number) { this._n = v; },
    });
    expect(reads).toBe(0);
    expect(state().n).toBe(1);
    state().n = 5;
    expect(seen.map((d) => d.path)).toEqual(['$._n']);
    const strict = guarded({ _n: 1, set n(v: number) { this._n = v; } }, { mode: 'throw' });
    expect(() => (strict.state().n = 2)).toThrow(SignalMutationError);
  });

  it('handles __proto__, symbols, null prototypes and inherited receivers', () => {
    const { state, seen } = guarded<Record<PropertyKey, unknown>>({ a: 1 });
    (state() as { __proto__: unknown })['__proto__'] = null;
    expect(Object.getPrototypeOf(state())).toBeNull();
    state()[Symbol('tag')] = 1;
    expect(seen.map((d) => [d.operation, d.path])).toEqual([['Prototype change', '$'], ['Assignment', '$["Symbol(tag)"]']]);
    const nul = guarded(Object.assign(Object.create(null) as { a: { n: number } }, { a: { n: 1 } }));
    nul.state().a.n = 2;
    expect(nul.codes()).toEqual(['NSG002']);
    const base = guarded({ x: 1 });
    const derived = Object.create(base.state()) as { x: number };
    derived.x = 2;
    expect(base.state().x).toBe(1);
    expect(base.seen).toEqual([]);
  });

  it('preserves holes and sparse arrays', () => {
    const sparse = [1, , 3] as (number | undefined)[]; // eslint-disable-line no-sparse-arrays
    const { state } = guarded(sparse);
    expect(1 in state()).toBe(false);
    expect(state().length).toBe(3);
    expect(1 in snapshot(state())).toBe(false);
    expect(state().indexOf(undefined)).toBe(-1);
  });

  it('leaves unsupported objects working and says so once per type', () => {
    class Service { #secret = 42; reveal() { return this.#secret; } }
    const el = document.createElement('div');
    const { state, seen } = guarded({ d: new Date(5), d2: new Date(6), s: new Service(), p: Promise.resolve(1), t: new Uint8Array(2), el, w: new WeakMap(), f: () => 1, re: /x/ });
    expect(state().d.getTime() + state().d2.getTime()).toBe(11);
    expect(state().s.reveal()).toBe(42);
    expect(state().el).toBe(el);
    state().t[0] = 1;
    expect(state().w.has({})).toBe(false);
    expect(state().p).toBeInstanceOf(Promise);
    expect(state().f()).toBe(1);
    expect(state().re.test('x')).toBe(true);
    expect(seen.every((d) => d.code === 'NSG011')).toBe(true);
    expect(seen.map((d) => d.message.split(' ')[0])).toEqual(['Date', 'Service', 'HTMLDivElement', 'Uint8Array', 'WeakMap', 'Promise', 'RegExp']);
  });

  it('leaves array subclasses and arrays without a prototype alone', () => {
    class List extends Array<number> {}
    const list = List.from([1]);
    expect(guarded(list).state()).toBe(list);
    const bare = Object.setPrototypeOf([1], null) as number[];
    expect(guarded(bare).codes()).toEqual(['NSG011']);
  });
});
