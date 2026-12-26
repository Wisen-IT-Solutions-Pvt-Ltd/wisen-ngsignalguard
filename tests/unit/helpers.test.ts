import { signal } from '@angular/core';
import { describe, expect, expectTypeOf, it } from 'vitest';
import { immutableSignal, patchSignal, type DeepReadonly } from 'wisen-ngsignalguard';
import { guarded } from '../helpers';

describe('immutableSignal', () => {
  it('freezes copies deeply and supports correct updates', () => {
    const source = { name: 'John', preferences: { theme: 'dark', tags: ['a'] } };
    const user = immutableSignal(source, { name: 'user' });
    expect(() => ((user() as typeof source).preferences.theme = 'light')).toThrow(TypeError);
    expect(() => (user() as typeof source).preferences.tags.push('b')).toThrow(TypeError);
    const tags = user().preferences.tags;
    user.update((c) => ({ ...c, preferences: { ...c.preferences, theme: 'light' } }));
    expect(user().preferences).toEqual({ theme: 'light', tags: ['a'] });
    expect(user().preferences.tags).toBe(tags);
    source.name = 'x';
    expect(user().name).toBe('John');
    user.set(source);
    expect(Object.isFrozen(source)).toBe(false);
  });

  it('can freeze in place, keeps unsupported values, and keeps equality', () => {
    const value = { when: new Date(0), m: new Map([['a', 1]]), id: 1 };
    const s = immutableSignal(value, { ownership: 'shared', equal: (a, b) => a.id === b.id });
    expect(s()).toBe(value);
    expect(s().when).toBe(value.when);
    expect(Object.isFrozen(value.m)).toBe(false);
    s.set({ ...value });
    expect(s()).toBe(value);
    expect(immutableSignal(5)()).toBe(5);
  });

  it('copies accessors without calling them', () => {
    let calls = 0;
    const s = immutableSignal({ get x() { calls++; return 1; } });
    expect(calls).toBe(0);
    expect(s().x).toBe(1);
  });

  it('survives very deep data without a stack overflow', () => {
    interface Deep { next?: Deep }
    const root: Deep = {};
    let at = root;
    for (let i = 0; i < 50_000; i++) at = at.next = {};
    expect(Object.isFrozen(immutableSignal(root)().next!.next)).toBe(true);
  });

  it('has deeply read-only types', () => {
    type T = { a: { b: number }[]; m: Map<string, { c: number }>; s: Set<number>; d: Date; f: () => void; o?: string };
    expectTypeOf<DeepReadonly<T>>().toEqualTypeOf<{
      readonly a: readonly { readonly b: number }[];
      readonly m: ReadonlyMap<string, { readonly c: number }>;
      readonly s: ReadonlySet<number>;
      readonly d: Date;
      readonly f: () => void;
      readonly o?: string;
    }>();
    const s = immutableSignal({ list: [1] });
    // @ts-expect-error compile-time protection
    expect(() => void s().list.push(2)).toThrow(TypeError); // eslint-disable-line @typescript-eslint/no-unsafe-call
  });
});

describe('patchSignal', () => {
  it('patches shallowly and keeps other references', () => {
    const { state, seen } = guarded<{ name: string; address: { city: string }; note: string | undefined }>({ name: 'John', address: { city: 'Chennai' }, note: 'x' });
    const before = state();
    patchSignal(state, { name: 'David', note: undefined });
    expect(state()).toEqual({ name: 'David', address: { city: 'Chennai' }, note: undefined });
    expect('note' in state()).toBe(true);
    expect(state().address).toBe(before.address);
    expect(before.name).toBe('John');
    patchSignal(state, (c) => ({ name: c.name + '!' }));
    expect(state().name).toBe('David!');
    expect(seen).toEqual([]);
  });

  it('works with native and immutable signals', () => {
    const n = signal({ a: 1, b: 2 });
    patchSignal(n, { a: 5 });
    expect(n()).toEqual({ a: 5, b: 2 });
    const i = immutableSignal({ a: 1, b: { c: 1 } });
    patchSignal(i, { a: 2 });
    expect(i()).toEqual({ a: 2, b: { c: 1 } });
    // @ts-expect-error unknown property
    patchSignal(n, { zzz: 1 });
  });

  it('is safe against prototype pollution', () => {
    const s = signal<{ a: number; role?: string }>({ a: 1 });
    patchSignal(s, JSON.parse('{"__proto__":{"role":"admin"},"constructor":{"x":1},"a":2}') as { a: number });
    expect(s().role).toBeUndefined();
    expect(Object.keys(s())).toEqual(['a']);
    expect(Object.getPrototypeOf(s())).toBe(Object.prototype);
    expect(({} as Record<string, unknown>)['role']).toBeUndefined();
  });

  it('keeps null prototypes and symbols, and rejects other shapes', () => {
    const key = Symbol('k');
    const s = signal(Object.assign(Object.create(null) as { a: number; [key]: number }, { a: 1, [key]: 2 }));
    patchSignal(s, { a: 2 });
    expect(Object.getPrototypeOf(s())).toBeNull();
    expect(s()[key]).toBe(2);
    for (const v of [[1], new Date(), null as never]) expect(() => patchSignal(signal<object>(v), {})).toThrow(TypeError);
  });
});
