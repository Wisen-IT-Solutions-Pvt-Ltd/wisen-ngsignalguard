import { computed } from '@angular/core';
import { describe, expect, it } from 'vitest';
import { SignalMutationError, collectionGuard, guardedSignal, unguard } from 'wisen-ngsignalguard';
import { guarded, silenceConsole } from '../helpers';

const user = () => ({ name: 'John', role: 'viewer', profile: { address: { city: 'Chennai' } }, tags: ['a'] as string[] });

describe('warn mode', () => {
  it('reports a direct assignment, lets it happen and does not notify', () => {
    const { state, seen } = guarded(user(), { name: 'UserState' });
    let runs = 0;
    const role = computed(() => (runs++, state().role));
    role();
    state().role = 'admin';
    expect(state().role).toBe('admin');
    expect(role()).toBe('viewer');
    expect(runs).toBe(1);
    expect(seen).toHaveLength(1);
    expect(seen[0]).toMatchObject({ schemaVersion: 1, code: 'NSG001', title: 'Direct mutation detected', severity: 'warning', confidence: 'confirmed', signalName: 'UserState', path: '$.role', operation: 'Assignment' });
    expect(seen[0]!.suggestions).toEqual(['signal.update((current) => ({ ...current, role: newValue }));']);
    expect(Object.isFrozen(seen[0])).toBe(true);
  });

  it('reports nested assignments with their path and a copy-ready fix', () => {
    const { state, seen } = guarded(user(), { name: 'app' });
    state().profile.address.city = 'Bangalore';
    expect(seen[0]).toMatchObject({ code: 'NSG002', path: '$.profile.address.city' });
    expect(seen[0]!.suggestions[0]).toBe('app.update((current) => ({ ...current, profile: { ...current.profile, address: { ...current.profile.address, city: newValue } } }));');
  });

  it('reports deletion, definition and prototype changes once each', () => {
    const { state, seen } = guarded<Record<string, unknown>>({ a: 1, b: 2 });
    delete state()['a'];
    delete state()['missing'];
    Object.defineProperty(state(), 'c', { value: 3, configurable: true, writable: true, enumerable: true });
    Object.setPrototypeOf(state(), null);
    Object.setPrototypeOf(state(), null);
    expect(seen.map((d) => [d.code, d.operation, d.path])).toEqual([
      ['NSG001', 'Deletion', '$.a'],
      ['NSG001', 'Property definition', '$.c'],
      ['NSG001', 'Prototype change', '$'],
    ]);
    expect(seen[0]!.suggestions[0]).toBe('signal.update((current) => (({ a, ...rest }) => rest)(current));');
    expect(state()).toEqual(Object.assign(Object.create(null), { b: 2, c: 3 }));
  });

  it('ignores assignments that change nothing', () => {
    const { state, seen } = guarded(user());
    state().name = 'John';
    state().profile = state().profile;
    expect(seen).toEqual([]);
  });

  it('prints to the console by default and honours console: false', () => {
    const out = silenceConsole();
    const s = guardedSignal(user(), { name: 'user' });
    s().role = 'admin';
    guardedSignal(user(), { console: false })().role = 'x';
    expect(out.calls()).toHaveLength(1);
    expect(out.calls()[0]).toBe(
      '[SignalGuard] WARNING NSG001: Direct mutation detected\n\nSignal: user\nPath: $.role\nOperation: Assignment\n\n' +
        'The value was changed without the signal setter. Computed signals, effects and templates may not be notified.\n\n' +
        'Suggested alternative:\n\nuser.update((current) => ({ ...current, role: newValue }));',
    );
  });

  it('de-duplicates repeats, treating array positions as one place', () => {
    const { state, seen } = guarded({ rows: [{ n: 0 }, { n: 0 }, { n: 0 }] }, { dedupeMs: 60_000 });
    for (const r of state().rows) r.n = 1;
    expect(seen.map((d) => d.path)).toEqual(['$.rows[0].n']);
  });
});

describe('throw mode', () => {
  it('blocks every kind of write before it happens', () => {
    const value = user();
    const copy = structuredClone(value);
    const { state, seen } = guarded(value, { name: 'UserState', mode: 'throw' });
    const attempts: (() => unknown)[] = [
      () => (state().name = 'David'),
      () => (state().profile.address.city = 'x'),
      () => delete (state() as Partial<ReturnType<typeof user>>).name,
      () => Object.defineProperty(state(), 'z', { value: 1 }),
      () => void Object.setPrototypeOf(state(), null),
      () => state().tags.push('b'),
      () => state().tags.sort(),
      () => (state().tags[0] = 'c'),
      () => (state().tags.length = 0),
      () => Reflect.deleteProperty(state().tags, 0),
      () => state.update((c) => { c.tags.push('x'); return c; }),
    ];
    for (const run of attempts) expect(run).toThrow(SignalMutationError);
    expect(value).toEqual(copy);
    expect(seen).toHaveLength(attempts.length);
    expect(new Set(seen.map((d) => d.code))).toEqual(new Set(['NSG012']));
    expect(seen[1]).toMatchObject({ relatedCode: 'NSG002', severity: 'error' });
  });

  it('throws a structured error without state values', () => {
    const { state } = guarded(user(), { name: 'UserState', mode: 'throw' });
    let error: unknown;
    try {
      state().name = 'TopSecretValue';
    } catch (e) {
      error = e;
    }
    expect(error).toBeInstanceOf(SignalMutationError);
    expect(error).toBeInstanceOf(Error);
    expect(error).toMatchObject({ name: 'SignalMutationError', code: 'NSG012', relatedCode: 'NSG001', signalName: 'UserState', path: '$.name', operation: 'Assignment' });
    expect(String(error)).toContain('Signal "UserState" cannot be mutated directly.');
    expect(String(error)).not.toContain('TopSecretValue');
  });

  it('does not print blocked mutations, because they are thrown', () => {
    const out = silenceConsole();
    expect(() => (guardedSignal(user(), { mode: 'throw' })().name = 'x')).toThrow();
    expect(out.calls()).toEqual([]);
  });

  it('allows reading, copying, freezing and correct updates', () => {
    const { state, seen } = guarded(user(), { mode: 'throw' });
    state.update((c) => ({ ...c, tags: [...c.tags, 'b'].sort().reverse() }));
    expect(state().tags).toEqual(['b', 'a']);
    Object.freeze(state());
    expect(JSON.parse(JSON.stringify(state()))).toEqual({ ...user(), tags: ['b', 'a'] });
    expect(seen).toEqual([]);
  });
});

describe('freeze mode', () => {
  it('stores a frozen copy and leaves the original alone', () => {
    const value = user();
    const { state } = guarded(value, { mode: 'freeze' });
    expect(() => (state().name = 'x')).toThrow(TypeError);
    expect(() => state().tags.push('x')).toThrow(TypeError);
    expect(() => (state().profile.address.city = 'x')).toThrow(TypeError);
    value.name = 'changed';
    expect(state().name).toBe('John');
    expect(Object.isFrozen(value)).toBe(false);
    state.set({ ...user(), name: 'new' });
    expect(Object.isFrozen(state().profile.address)).toBe(true);
    expect(structuredClone(state()).name).toBe('new');
  });

  it('freezes in place only with ownership: shared', () => {
    const value = user();
    const { state } = guarded(value, { mode: 'freeze', ownership: 'shared' });
    expect(state()).toBe(value);
    expect(Object.isFrozen(value.profile.address)).toBe(true);
  });

  it('reports unsupported roots', () => {
    const { codes } = guarded(new Date(0), { mode: 'freeze' });
    expect(codes()).toEqual(['NSG011']);
  });
});

describe('arrays', () => {
  const cases: [string, (a: number[]) => unknown, string][] = [
    ['push()', (a) => a.push(9, 8), '[...current, newItem]'],
    ['pop()', (a) => a.pop(), 'current.slice(0, -1)'],
    ['shift()', (a) => a.shift(), 'current.slice(1)'],
    ['unshift()', (a) => a.unshift(9), '[newItem, ...current]'],
    ['splice()', (a) => a.splice(0, 2, 7), '[...current.slice(0, start), ...newItems, ...current.slice(start + deleteCount)]'],
    ['sort()', (a) => a.sort((x, y) => y - x), '[...current].sort(compare)'],
    ['reverse()', (a) => a.reverse(), '[...current].reverse()'],
    ['fill()', (a) => a.fill(0), '[...current].fill(value)'],
    ['copyWithin()', (a) => a.copyWithin(0, 1), '[...current].copyWithin(target, start)'],
    ['Assignment', (a) => (a[0] = 42), 'current.map((item, i) => (i === 0 ? newItem : item))'],
    ['Assignment', (a) => (a.length = 0), 'current.slice(0, newLength)'],
    ['Deletion', (a) => Reflect.deleteProperty(a, 2), 'current.filter((_, i) => i !== 2)'],
  ];

  it.each(cases)('%s behaves natively and gives one diagnostic', (operation, run, fix) => {
    const plain = [3, 1, 2];
    const expected = run(plain);
    const { state, seen } = guarded([3, 1, 2], { name: 'numbers' });
    const result = run(state());
    expect(unguard(state())).toStrictEqual(plain);
    if (expected === plain) expect(result).toBe(state());
    else expect(result).toStrictEqual(expected);
    expect(seen).toHaveLength(1);
    expect(seen[0]).toMatchObject({ code: 'NSG003', operation });
    expect(seen[0]!.suggestions).toEqual([`numbers.update((current) => ${fix});`]);
  });

  it('reports nested arrays with the full path', () => {
    const { state, seen } = guarded({ cart: { items: [{ qty: 1 }] } }, { name: 'cart' });
    state().cart.items.push({ qty: 2 });
    state().cart.items[1]!.qty = 5;
    expect(seen.map((d) => [d.code, d.path])).toEqual([
      ['NSG003', '$.cart.items'],
      ['NSG002', '$.cart.items[1].qty'],
    ]);
    expect(seen[1]!.suggestions[0]).toBe('cart.update((current) => ({ ...current, cart: { ...current.cart, items: current.cart.items.map((item, i) => (i === 1 ? ({ ...item, qty: newValue }) : item)) } }));');
  });

  it('keeps element identity in removed elements and comparators', () => {
    const { state } = guarded([{ n: 2 }, { n: 1 }, { n: 3 }]);
    const [a, b, c] = state();
    const compared = new Set<unknown>();
    state().sort((x, y) => (compared.add(x), compared.add(y), x.n - y.n));
    expect([...compared].every((x) => [a, b, c].includes(x as { n: number }))).toBe(true);
    expect(state().pop()).toBe(c);
    expect(state().splice(0, 1)[0]).toBe(b);
    expect(state()[0]).toBe(a);
  });

  it('finds items by original and by guarded reference', () => {
    const one = { id: 1 };
    const two = { id: 2 };
    const { state } = guarded([one, two, one]);
    expect(state().includes(one)).toBe(true);
    expect(state().indexOf(two)).toBe(1);
    expect(state().indexOf(state()[1]!)).toBe(1);
    expect(state().lastIndexOf(one)).toBe(2);
    expect(state().lastIndexOf(one, 1)).toBe(0);
    expect(state().includes({ id: 1 })).toBe(false);
    expect(guarded([NaN]).state().includes(NaN)).toBe(true);
  });

  it('reads natively: iteration, map, filter, concat, isArray, JSON', () => {
    const { state, seen } = guarded([1, 2, 3]);
    expect(Array.isArray(state())).toBe(true);
    expect([...state()]).toEqual([1, 2, 3]);
    expect(state().map((x) => x * 2).filter((x) => x > 2).concat(state())).toEqual([4, 6, 1, 2, 3]);
    expect(JSON.stringify(state())).toBe('[1,2,3]');
    expect(Array.prototype.push.call([], 1)).toBe(1);
    expect(state().push.call([5] as never, 6)).toBe(2);
    expect(seen).toEqual([]);
  });
});

describe('same-reference updates', () => {
  it('is a confirmed warning after an observed mutation', () => {
    const { state, seen } = guarded({ name: 'John' });
    const current = state();
    current.name = 'David';
    state.set(current);
    expect(seen.map((d) => [d.code, d.severity, d.confidence])).toEqual([
      ['NSG001', 'warning', 'confirmed'],
      ['NSG005', 'warning', 'confirmed'],
    ]);
  });

  it('is only informational without one, and silent for update(c => c)', () => {
    const { state, seen } = guarded({ name: 'John' });
    state.set(state());
    state.update((c) => c);
    expect(seen.map((d) => [d.code, d.severity, d.confidence])).toEqual([['NSG005', 'info', 'unknown']]);
  });

  it('reports the bump trick: mutate, then update(c => c)', () => {
    const { state, codes } = guarded({ name: 'John' });
    state().name = 'x';
    state.update((c) => c);
    expect(codes()).toEqual(['NSG001', 'NSG005']);
  });

  it('forgets the mutation after a real update and with equality that always notifies', () => {
    const { state, codes } = guarded({ name: 'John' }, { rules: { NSG001: 'off' } });
    state().name = 'x';
    state.set({ name: 'y' });
    state.set(state());
    expect(codes()).toEqual(['NSG005']);
    const always = guarded({ n: 1 }, { equal: () => false });
    always.state.set(always.state());
    expect(always.codes()).toEqual([]);
  });
});

describe('mutable update callbacks', () => {
  const cart = () => ({ items: [1], total: 0 });

  it('reports mutation + same reference once', () => {
    const { state, seen } = guarded(cart(), { name: 'cart' });
    state.update((c) => {
      c.items.push(2);
      c.total++;
      return c;
    });
    expect(seen).toHaveLength(1);
    expect(seen[0]).toMatchObject({ code: 'NSG006', severity: 'warning', path: '$.items', operation: 'push()' });
    expect(seen[0]!.message).toContain('returned the same reference');
    expect(seen[0]!.suggestions[0]).toBe('cart.update((current) => ({ ...current, items: [...current.items, newItem] }));');
  });

  it('distinguishes a new reference, a throw and equality that notifies', () => {
    const a = guarded(cart());
    a.state.update((c) => (c.items.push(2), { ...c }));
    expect(a.seen[0]!.message).toContain('before returning a new reference');
    const b = guarded(cart());
    expect(() => b.state.update((c) => { c.total = 1; throw new Error('x'); })).toThrow('x');
    expect(b.seen[0]!.message).toContain('then threw');
    expect(b.codes()).toEqual(['NSG006']);
    const c = guarded(cart(), { equal: () => false });
    c.state.update((v) => ((v.total = 1), v));
    expect(c.seen[0]).toMatchObject({ code: 'NSG006', severity: 'info' });
  });

  it('is silent for immutable updates and for changes to new objects', () => {
    const { state, seen } = guarded(cart());
    state.update((c) => {
      const next = { ...c, items: [...c.items] };
      next.items.push(2);
      next.total = 5;
      return next;
    });
    expect(state()).toEqual({ items: [1, 2], total: 5 });
    expect(seen).toEqual([]);
  });

  it('reports reentrant writes and recovers after errors', () => {
    const { state, codes } = guarded({ n: 1 });
    state.update((c) => {
      state.set({ n: 9 });
      return c;
    });
    expect(codes()).toEqual(['NSG010']);
    expect(() => state.update(() => { throw new Error('x'); })).toThrow();
    state.set({ n: 2 });
    state().n = 3;
    expect(codes()).toEqual(['NSG010', 'NSG001']);
  });
});

describe('custom equality', () => {
  it('reports a suppressed new reference as information', () => {
    const { state, seen } = guarded({ id: 1, name: 'John' }, { equal: (a, b) => a.id === b.id });
    state.set({ id: 1, name: 'David' });
    expect(state().name).toBe('John');
    expect(seen[0]).toMatchObject({ code: 'NSG007', severity: 'info' });
    state.set({ id: 2, name: 'David' });
    state.set(state());
    expect(seen.map((d) => d.code)).toEqual(['NSG007', 'NSG005']);
  });

  it('keeps guarding the retained value after a suppressed update', () => {
    const { state, seen } = guarded({ id: 1, a: { n: 1 } }, { equal: (a, b) => a.id === b.id, rules: { NSG007: 'off' } });
    const kept = state();
    state.set({ id: 1, a: { n: 2 } });
    expect(state()).toBe(kept);
    state().a.n = 5;
    expect(seen.map((d) => [d.code, d.path])).toEqual([['NSG002', '$.a.n']]);
  });
});

describe('stale references', () => {
  it('reports a mutation of a replaced root', () => {
    const { state, seen } = guarded({ count: 0 });
    const old = state();
    state.set({ count: 10 });
    old.count = 20;
    expect(seen[0]).toMatchObject({ code: 'NSG008', confidence: 'inferred', path: '$.count' });
    expect(state().count).toBe(10);
  });

  it('knows that structurally shared objects are still current', () => {
    const { state, seen } = guarded({ user: { name: 'a' }, n: 0 });
    const retained = state().user;
    state.update((c) => ({ ...c, n: 1 }));
    retained.name = 'b';
    expect(seen[0]).toMatchObject({ code: 'NSG002', confidence: 'confirmed', path: '$.user.name' });
  });

  it('marks detached nested objects as uncertain', () => {
    const { state, seen } = guarded<{ user: { name: string } | null }>({ user: { name: 'a' } });
    const retained = state().user!;
    state.set({ user: { name: 'b' } });
    retained.name = 'c';
    state.set({ user: null });
    retained.name = 'd';
    expect(seen.map((d) => [d.code, d.confidence])).toEqual([['NSG008', 'unknown'], ['NSG008', 'unknown']]);
  });

  it('treats an old state kept inside the new one as current', () => {
    const { state, seen } = guarded<{ n: number; prev?: { n: number } }>({ n: 1 });
    state.set({ n: 2, prev: state() });
    state().prev!.n = 5;
    expect(seen[0]).toMatchObject({ code: 'NSG002', path: '$.prev.n' });
  });
});

describe('update frequency', () => {
  it('reports only above the threshold and only when enabled', () => {
    const { state, seen } = guarded(0, { updateFrequency: { enabled: true, threshold: 10, windowMs: 60_000 }, dedupeMs: 60_000 });
    for (let i = 0; i < 10; i++) state.set(i);
    expect(seen).toEqual([]);
    for (let i = 0; i < 10; i++) state.set(100);
    expect(seen).toHaveLength(1);
    expect(seen[0]).toMatchObject({ code: 'NSG009', confidence: 'inferred' });
    expect(seen[0]!.message).toMatch(/^More than 10 write attempts within 60000 ms \(11 attempts and 9 accepted/);
    const off = guarded(0);
    for (let i = 0; i < 500; i++) off.state.set(i);
    expect(off.seen).toEqual([]);
  });
});

describe('options', () => {
  it('ignorePaths permits intentional mutable areas, also in throw mode', () => {
    const { state, seen } = guarded({ cache: { a: 1 }, cached: 1, rows: [{ ui: { open: false }, id: 1 }] }, { mode: 'throw', ignorePaths: ['$.cache', '$.rows[*].ui'] });
    state().cache.a = 2;
    state().rows[0]!.ui.open = true;
    expect(state().cache.a).toBe(2);
    expect(() => (state().cached = 2)).toThrow(SignalMutationError);
    expect(() => (state().rows[0]!.id = 2)).toThrow(SignalMutationError);
    expect(seen).toHaveLength(2);
  });

  it('rules change severity or silence, but never unblock', () => {
    const { state, seen } = guarded({ n: 1, a: { b: 1 } }, { rules: { NSG001: 'error', NSG002: 'off' } });
    state().n = 2;
    state().a.b = 2;
    expect(seen.map((d) => [d.code, d.severity])).toEqual([['NSG001', 'error']]);
    const strict = guarded({ n: 1 }, { mode: 'throw', rules: { NSG001: 'off', NSG012: 'off' } });
    expect(() => (strict.state().n = 2)).toThrow();
    expect(strict.seen).toEqual([]);
  });

  it('limits depth, once and visibly', () => {
    const { state, seen } = guarded({ a: { b: { c: { d: 1 } } } }, { maxDepth: 1 });
    state().a.b.c.d = 2;
    state().a.b.c.d = 3;
    expect(seen.map((d) => [d.code, d.path])).toEqual([['NSG013', '$.a.b']]);
    const shallow = guarded({ a: { b: 1 }, n: 1 }, { deep: false });
    shallow.state().a.b = 2;
    shallow.state().n = 2;
    expect(shallow.codes()).toEqual(['NSG001']);
  });

  it('falls back to safe defaults for invalid values', () => {
    const { state, codes } = guarded({ a: { n: 1 } }, { mode: 'loud' as never, maxDepth: -1, dedupeMs: NaN, updateFrequency: { enabled: true, threshold: -5, windowMs: 0 } });
    state().a.n = 2;
    expect(codes()).toEqual(['NSG002']);
  });

  it('captures stacks only when asked', () => {
    const without = guarded({ n: 1 });
    without.state().n = 2;
    expect(without.seen[0]!.stack).toBeUndefined();
    const withStack = guarded({ n: 1 }, { captureStack: true });
    withStack.state().n = 2;
    expect(withStack.seen[0]!.stack).toContain('mutations.test');
  });

  it('survives a throwing onDiagnostic and mutations made inside it', () => {
    const out = silenceConsole();
    const s = guardedSignal({ n: 1 }, { console: false, dedupeMs: 0, onDiagnostic: () => { s().n++; throw new Error('bad'); } });
    s().n = 5;
    expect(s().n).toBe(6);
    expect(out.calls()).toEqual(['[SignalGuard] onDiagnostic failed:']);
  });
});

describe('Map and Set', () => {
  const guardedSet = <T>(v: T, mode: 'warn' | 'throw' = 'warn') => guarded(v, { collections: collectionGuard, name: 'ids', mode });

  it('reports real Set changes with native results', () => {
    const { state, seen } = guardedSet(new Set([1]));
    expect(state().add(10)).toBe(state());
    expect(state().add(10).size).toBe(2);
    expect(state().delete(99)).toBe(false);
    expect(state().delete(1)).toBe(true);
    state().clear();
    state().clear();
    expect(seen.map((d) => [d.code, d.operation])).toEqual([['NSG004', 'Set.add()'], ['NSG004', 'Set.delete()'], ['NSG004', 'Set.clear()']]);
    expect(seen[0]!.suggestions[0]).toBe('ids.update((current) => new Set(current).add(value));');
  });

  it('reports real Map changes and guards values', () => {
    const key = {};
    const { state, seen } = guardedSet({ m: new Map<unknown, { n: number }>([[key, { n: 1 }]]) });
    const m = state().m;
    expect(m.get(key)).toBe(m.get(key));
    m.get(key)!.n = 2;
    for (const [k, v] of m) {
      expect(k).toBe(key);
      v.n = 3;
    }
    m.forEach((v, _k, self) => (expect(self).toBe(m), (v.n = 4)));
    for (const v of m.values()) v.n = 5;
    expect(new Set(seen.map((d) => d.path))).toEqual(new Set(['$.m.<entry>.n']));
    expect(seen).toHaveLength(4);
    expect(m.set('x', { n: 0 })).toBe(m);
    m.set('x', unguard(m.get('x')!));
    expect(m.delete('x')).toBe(true);
    expect(seen.slice(4).map((d) => d.operation)).toEqual(['Map.set()', 'Map.delete()']);
  });

  it('keeps native reading behaviour', () => {
    const { state } = guardedSet(new Map([['a', 1]]));
    const m = state();
    expect(m).toBeInstanceOf(Map);
    expect(m.constructor).toBe(Map);
    expect(m.size).toBe(1);
    expect(m.has('a')).toBe(true);
    expect([...m.keys()]).toEqual(['a']);
    expect(new Map(m)).toEqual(new Map([['a', 1]]));
    expect([...m.entries()]).toEqual([['a', 1]]);
    expect(Object.prototype.toString.call(m)).toBe('[object Map]');
  });

  it('blocks in throw mode, and correct updates work', () => {
    const { state } = guardedSet(new Set([1]), 'throw');
    expect(() => state().add(2)).toThrow(SignalMutationError);
    expect(() => state().clear()).toThrow(SignalMutationError);
    state.update((c) => new Set(c).add(2));
    expect([...state()]).toEqual([1, 2]);
  });

  it('leaves subclasses alone, and says so without the guard', () => {
    class MySet extends Set<number> {}
    const sub = guardedSet(new MySet([1]));
    sub.state().add(2);
    expect(sub.codes()).toEqual(['NSG011']);
    const plain = guarded({ s: new Set([1]) });
    plain.state().s.add(2);
    expect(plain.seen[0]).toMatchObject({ code: 'NSG011', severity: 'info', path: '$.s' });
    expect(plain.seen[0]!.message).toContain('collectionGuard');
  });
});

describe('unsupported collections in freeze mode', () => {
  it('does not suggest collectionGuard, which cannot help there', () => {
    const { seen } = guarded(new Set([1]), { mode: 'freeze' });
    expect(seen[0]!.message).toBe('Set values are stored as they are; mutations inside them are not detected.');
  });
});
