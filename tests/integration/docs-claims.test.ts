import * as core from '@angular/core';
import { isSignal, signal } from '@angular/core';
import { describe, expect, it } from 'vitest';
import { collectionGuard, guardedReadonly, guardedSignal, snapshot, unguard } from 'wisen-ngsignalguard';
import { guarded } from '../helpers';

// Statements in the documentation that no other test covers.
describe('documentation claims', () => {
  it('Array.prototype.push.call is seen as individual writes', () => {
    const { state, codes } = guarded({ items: [1] });
    Array.prototype.push.call(state().items, 2);
    expect(state().items).toEqual([1, 2]);
    expect(codes().length).toBeGreaterThan(0);
    expect(new Set(codes())).toEqual(new Set(['NSG003']));
  });

  it('callbacks compare guarded references; unguard() helps', () => {
    const original = { id: 1 };
    const { state } = guarded([original]);
    expect(state().find((x) => x === original)).toBeUndefined();
    expect(state().find((x) => unguard(x) === original)).toBe(state()[0]);
  });

  it('two signals from one constant are not identical, moved values are', () => {
    const constant = { n: 1 };
    const a = guarded(constant).state;
    const b = guarded(constant).state;
    expect(a()).not.toBe(b());
    b.set(a());
    expect(b()).toBe(a());
  });

  it('Map prototype methods need the original', () => {
    const { state } = guarded(new Map([[1, 1]]), { collections: collectionGuard });
    expect(() => void Map.prototype.get.call(state(), 1)).toThrow(TypeError);
    expect(unguard(state()).get(1)).toBe(1);
  });

  it('a frozen view copies again when the source changes', () => {
    const source = signal({ a: { n: 1 } });
    const view = guardedReadonly(source, { mode: 'freeze' });
    const first = view();
    expect(Object.isFrozen(first.a)).toBe(true);
    expect(view()).toBe(first);
    source.set({ a: { n: 2 } });
    expect(view().a.n).toBe(2);
    expect(Object.isFrozen(source().a)).toBe(false);
  });

  it('descriptors and objects frozen later expose unguarded children', () => {
    const { state } = guarded({ a: { n: 1 } });
    const child = state().a;
    expect(Object.getOwnPropertyDescriptor(state(), 'a')!.value).toBe(unguard(child));
    Object.freeze(state());
    expect(state().a).toBe(unguard(child));
  });

  it('public type checks recognise a guarded signal', () => {
    const s = guardedSignal({ n: 1 });
    expect(isSignal(s)).toBe(true);
    // Public in newer Angular versions only.
    const isWritable = (core as unknown as Record<string, ((s: unknown) => boolean) | undefined>)['isWritableSignal'];
    if (isWritable) expect(isWritable(s)).toBe(true);
    expect(snapshot(s())).toEqual({ n: 1 });
  });
});
