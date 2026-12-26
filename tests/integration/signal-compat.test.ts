import { ApplicationRef, ChangeDetectionStrategy, Component, Injector, computed, effect, isSignal, provideZonelessChangeDetection, signal, untracked, type WritableSignal } from '@angular/core';
import { toObservable, toSignal } from '@angular/core/rxjs-interop';
import { TestBed } from '@angular/core/testing';
import { describe, expect, expectTypeOf, it, vi } from 'vitest';
import { guardedReadonly, guardedSignal, type GuardedSignalOptions } from 'wisen-ngsignalguard';
import { guarded, silenceConsole } from '../helpers';

interface State {
  count: number;
  items: string[];
}
const initial = (): State => ({ count: 0, items: ['a'] });

// The same behaviour must hold for a native signal and for every guard mode.
const factories: [string, <T>(v: T, o?: GuardedSignalOptions<T>) => WritableSignal<T>][] = [
  ['native signal', (v, o) => signal(v, o?.equal ? { equal: o.equal } : {})],
  ['off', (v, o) => guardedSignal(v, { ...o, mode: 'off' })],
  ['warn', (v, o) => guardedSignal(v, { ...o, mode: 'warn' })],
  ['throw', (v, o) => guardedSignal(v, { ...o, mode: 'throw' })],
  ['freeze', (v, o) => guardedSignal(v, { ...o, mode: 'freeze' })],
  ['warn + clone', (v, o) => guardedSignal(v, { ...o, ownership: 'clone' })],
];

describe.each(factories)('Angular signal behaviour: %s', (_name, make) => {
  it('reads, sets and updates', () => {
    const s = make(initial());
    expect(s()).toEqual({ count: 0, items: ['a'] });
    s.set({ count: 1, items: [] });
    expect(s().count).toBe(1);
    s.update((c) => ({ ...c, count: c.count + 1 }));
    expect(s()).toEqual({ count: 2, items: [] });
  });

  it('is a real signal with a native read-only view', () => {
    const s = make(initial());
    const ro = s.asReadonly();
    expect(isSignal(s)).toBe(true);
    expect(isSignal(ro)).toBe(true);
    expect('set' in ro).toBe(false);
    expect('update' in ro).toBe(false);
    s.set({ count: 5, items: [] });
    expect(ro().count).toBe(5);
    expect(ro()).toBe(s());
  });

  it('returns stable references', () => {
    const s = make(initial());
    expect(s()).toBe(s());
    expect(s().items).toBe(s().items);
    const items = s().items;
    s.update((c) => ({ ...c, count: 1 }));
    expect(s().items).toBe(items);
  });

  it('drives computed signals once per change', () => {
    const s = make(initial());
    const runs = vi.fn();
    const double = computed(() => (runs(), s().count * 2));
    expect(double()).toBe(0);
    expect(double()).toBe(0);
    s.update((c) => ({ ...c, count: 4 }));
    expect(double()).toBe(8);
    expect(runs).toHaveBeenCalledTimes(2);
  });

  it('does not notify for the same reference or equal primitives', () => {
    silenceConsole();
    const s = make(initial());
    const n = make(1);
    const runs = vi.fn();
    const both = computed(() => (runs(), s().count + n()));
    both();
    s.set(s());
    s.update((c) => c);
    n.set(1);
    both();
    expect(runs).toHaveBeenCalledTimes(1);
  });

  it('runs effects once per change and respects untracked', () => {
    const s = make(initial());
    const other = make(1);
    const log: number[] = [];
    TestBed.runInInjectionContext(() => effect(() => void log.push(s().count + untracked(other))));
    TestBed.tick();
    other.set(2);
    TestBed.tick();
    s.update((c) => ({ ...c, count: 10 }));
    TestBed.tick();
    expect(log).toEqual([1, 12]);
  });

  it('calls equality once per write, with the previous and next value', () => {
    const equal = vi.fn((a: State, b: State) => a.count === b.count);
    const s = make(initial(), { equal });
    const before = s();
    s.set({ count: 0, items: ['x'] });
    expect(equal).toHaveBeenCalledTimes(1);
    expect(s()).toBe(before);
    s.set({ count: 1, items: ['x'] });
    s.update((c) => ({ ...c, count: 2 }));
    expect(equal).toHaveBeenCalledTimes(3);
    expect(equal.mock.calls[2]!.map((v) => v.count)).toEqual([1, 2]);
    expect(s().count).toBe(2);
  });

  it('propagates errors from equality and updaters and stays usable', () => {
    let fail = true;
    const s = make({ n: 1 }, { equal: () => { if (fail) throw new Error('eq'); return false; } });
    expect(() => s.set({ n: 2 })).toThrow('eq');
    expect(s().n).toBe(1);
    fail = false;
    expect(() => s.update(() => { throw new RangeError('up'); })).toThrow(RangeError);
    s.set({ n: 3 });
    expect(s().n).toBe(3);
  });

  it('calls the updater exactly once and allows nested writes', () => {
    silenceConsole();
    const s = make({ n: 1 });
    const updater = vi.fn((c: { n: number }) => {
      s.set({ n: 50 });
      return { n: c.n + 1 };
    });
    s.update(updater);
    expect(updater).toHaveBeenCalledTimes(1);
    expect(s().n).toBe(2);
  });

  it('rejects writes inside computed like Angular does', () => {
    const s = make(1);
    expect(() => computed(() => s.set(2))()).toThrow(/NG0?600|not allowed/);
  });

  it('works with toSignal and toObservable', () => {
    const s = make(initial());
    const values: number[] = [];
    TestBed.runInInjectionContext(() => {
      const back = toSignal(toObservable(s), { requireSync: false });
      effect(() => void values.push(back()?.count ?? -1));
    });
    TestBed.tick();
    s.set({ count: 7, items: [] });
    TestBed.tick();
    expect(values.at(-1)).toBe(7);
  });

  it('renders in zoneless OnPush templates', async () => {
    const s = make({ user: { name: 'John' }, rows: [{ id: 1 }, { id: 2 }] });
    @Component({ template: '<b>{{ s().user.name }}</b>@for (r of s().rows; track r) {<i>{{ r.id }}</i>}', changeDetection: ChangeDetectionStrategy.OnPush })
    class Cmp {
      s = s;
    }
    TestBed.configureTestingModule({ providers: [provideZonelessChangeDetection()] });
    const f = TestBed.createComponent(Cmp);
    await f.whenStable();
    const first = (f.nativeElement as HTMLElement).querySelector('i');
    expect(f.nativeElement.textContent).toBe('John12');
    s.update((c) => ({ ...c, user: { name: 'David' }, rows: [...c.rows, { id: 3 }] }));
    await f.whenStable();
    expect(f.nativeElement.textContent).toBe('David123');
    // `track` by object reference keeps the existing rows.
    expect((f.nativeElement as HTMLElement).querySelector('i')).toBe(first);
  });
});

describe('primitives', () => {
  it.each([0, 'x', true, null, undefined, 5n, Symbol('s'), NaN])('stores %s as is, without diagnostics', (v) => {
    const { state, seen } = guarded<unknown>(v);
    expect(Object.is(state(), v)).toBe(true);
    state.set(v);
    state.update((c) => c);
    expect(seen).toEqual([]);
  });

  it('switches between primitive and object values', () => {
    const { state, codes } = guarded<{ a: number } | null>(null);
    state.set({ a: 1 });
    state()!.a = 2;
    state.set(null);
    expect(state()).toBeNull();
    expect(codes()).toEqual(['NSG001']);
  });
});

describe('production-like off mode', () => {
  it('returns untouched values and native behaviour', () => {
    const value = initial();
    for (const o of [{ mode: 'off' }, { enabled: false }] as const) {
      const s = guardedSignal(value, o);
      expect(s()).toBe(value);
      expect(Object.keys(s).sort()).toEqual(Object.keys(signal(1)).sort());
    }
  });
});

describe('guardedReadonly', () => {
  // `input()` needs AOT; scripts/compatibility.mjs builds a component that uses it.
  it('guards computed() values in a template and keeps tracking', () => {
    const { seen } = guarded(0);
    const source = signal({ user: { name: 'John' } });
    @Component({ template: '{{ safe().name }}' })
    class User {
      readonly safe = guardedReadonly(computed(() => source().user), { name: 'user', console: false, onDiagnostic: (d) => seen.push(d) });
    }
    const f = TestBed.createComponent(User);
    f.detectChanges();
    f.componentInstance.safe().name = 'x';
    expect(seen[0]).toMatchObject({ code: 'NSG001', path: '$.name', signalName: 'user' });
    expect(seen[0]!.suggestions[0]).toMatch(/where it is owned/);
    source.set({ user: { name: 'David' } });
    f.detectChanges();
    expect(f.nativeElement.textContent).toBe('David');
  });

  it('blocks in throw mode and is the source itself when off', () => {
    const source = signal({ a: { b: 1 } });
    const view = guardedReadonly(computed(() => source().a), { mode: 'throw' });
    expect(() => (view().b = 2)).toThrow(/cannot be mutated/);
    expect(source().a.b).toBe(1);
    expect(guardedReadonly(source, { mode: 'off' })).toBe(source);
  });

  it('respects custom equality', () => {
    const source = signal({ id: 1, n: 1 });
    const view = guardedReadonly(source, { equal: (a, b) => a.id === b.id });
    const first = view();
    source.set({ id: 1, n: 2 });
    expect(view()).toBe(first);
  });
});

describe('types', () => {
  it('infers like signal()', () => {
    expectTypeOf(guardedSignal(0)).toEqualTypeOf<WritableSignal<number>>();
    expectTypeOf(guardedSignal<string | null>(null)).toEqualTypeOf<WritableSignal<string | null>>();
    expectTypeOf(guardedSignal({ a: [1] })).toEqualTypeOf<WritableSignal<{ a: number[] }>>();
  });
});

describe('isolation', () => {
  it('works in an effect without adding dependencies or runs', () => {
    const { state, codes } = guarded({ n: 0 });
    const reported = signal(0);
    const { state: noisy } = guarded({ n: 0 }, { onDiagnostic: () => reported.update((v) => reported() + v) });
    const runs = vi.fn();
    const injector = TestBed.inject(Injector);
    effect(() => { runs(); state().n; noisy().n++; }, { injector });
    TestBed.inject(ApplicationRef).tick();
    reported.set(9);
    TestBed.tick();
    expect(runs).toHaveBeenCalledTimes(1);
    expect(codes()).toEqual([]);
  });
});
