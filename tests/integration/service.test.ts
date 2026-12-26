import { EnvironmentInjector, Injector, InjectionToken, computed, createEnvironmentInjector, effect, inject, provideZonelessChangeDetection, runInInjectionContext, signal } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { describe, expect, it, vi } from 'vitest';
import {
  SignalGuardService,
  SignalMutationError,
  collectionGuard,
  guardedSignal,
  provideSignalGuard,
  provideSignalGuardReporter,
  type SignalGuardConfig,
  type SignalGuardDiagnostic,
} from 'wisen-ngsignalguard';
import { silenceConsole } from '../helpers';

function setup(config: SignalGuardConfig = {}) {
  TestBed.configureTestingModule({ providers: [provideZonelessChangeDetection(), provideSignalGuard({ console: false, dedupeMs: 0, ...config })] });
  const guard = TestBed.inject(SignalGuardService);
  const run = <T>(fn: () => T) => TestBed.runInInjectionContext(fn);
  return { guard, run };
}

describe('configuration', () => {
  it('prefers local options over the injector over defaults', () => {
    const { run, guard } = setup({ mode: 'throw' });
    const a = run(() => guardedSignal({ n: 1 }, { name: 'a' }));
    const b = run(() => guardedSignal({ n: 1 }, { name: 'b', mode: 'warn' }));
    const c = run(() => guardedSignal({ n: 1 }, { name: 'c', mode: undefined as never }));
    expect(() => (a().n = 2)).toThrow(SignalMutationError);
    expect(() => (b().n = 2)).not.toThrow();
    expect(() => (c().n = 2)).toThrow(SignalMutationError);
    expect(guard.diagnostics().map((d) => [d.signalName, d.code])).toEqual([['a', 'NSG012'], ['b', 'NSG001'], ['c', 'NSG012']]);
  });

  it('uses defaults outside an injection context, and the injector when given', () => {
    const out = silenceConsole();
    const { guard } = setup({ mode: 'throw' });
    const outside = guardedSignal({ n: 1 });
    outside().n = 2;
    expect(out.calls()).toHaveLength(1);
    const withInjector = guardedSignal({ n: 1 }, { injector: TestBed.inject(Injector) });
    expect(() => (withInjector().n = 2)).toThrow();
    expect(() => (guard.signal({ n: 1 }, { name: 'made' })().n = 2)).toThrow();
    expect(guard.diagnostics()).toHaveLength(2);
    expect(guardedSignal({ n: 1 }, { injector: Injector.create({ providers: [] }), console: false })()).toEqual({ n: 1 });
  });

  it('can turn the guard off for a whole injector', () => {
    const { run } = setup({ enabled: false });
    const value = {};
    expect(run(() => guardedSignal(value))()).toBe(value);
    const strict = run(() => guardedSignal({ n: 1 }, { enabled: true, mode: 'throw' }));
    expect(() => (strict().n = 2)).toThrow();
  });

  it('keeps applications and child injectors separate', () => {
    const { guard } = setup();
    const child = createEnvironmentInjector([provideSignalGuard({ console: false, collections: collectionGuard })], TestBed.inject(EnvironmentInjector));
    const s = runInInjectionContext(child, () => guardedSignal(new Set([1])));
    s().add(2);
    expect(child.get(SignalGuardService).diagnostics()).toHaveLength(1);
    expect(guard.diagnostics()).toEqual([]);
    child.destroy();
  });
});

describe('SignalGuardService', () => {
  it('exposes signals, filters and statistics', () => {
    const { guard, run } = setup({ collections: collectionGuard, dedupeMs: 60_000, rules: { NSG007: 'info' } });
    const latest = computed(() => guard.latestDiagnostic()?.code);
    expect(latest()).toBeUndefined();
    const cart = run(() => guardedSignal({ items: [1], a: { n: 0 }, ids: new Set<number>(), v: 0 }, { name: 'CartState', equal: (x, y) => x.v === y.v }));
    const strict = run(() => guardedSignal({ n: 0 }, { name: 'strict', mode: 'throw' }));
    cart().items.push(2);
    cart().items.push(3);
    cart().a.n = 1;
    cart().v = 1;
    cart().ids.add(1);
    cart.set(cart());
    cart.set({ ...cart() });
    cart.update((c) => (c.items.pop(), c));
    cart.update((c) => (cart.set({ ...c, v: 9 }), c));
    const old = cart();
    cart.set({ ...old, v: 100 });
    old.v = 5;
    expect(() => (strict().n = 1)).toThrow();
    expect(latest()).toBe('NSG012');
    expect(guard.statistics()).toEqual(guard.getStatistics());
    expect(guard.getStatistics()).toMatchObject({
      mutations: 8, directMutations: 2, nestedMutations: 1, arrayMutations: 3, collectionMutations: 1, staleMutations: 1, blockedMutations: 1,
      sameReferenceUpdates: 1, mutableUpdates: 1, equalitySuppressions: 1, reentrantUpdates: 1, repeats: 1,
      topSignals: [{ name: 'CartState', count: 10 }, { name: 'strict', count: 1 }],
    });
    expect(guard.getStatistics().topCodes[0]).toEqual({ code: 'NSG003', count: 2 });
    expect(guard.getDiagnostics({ code: 'NSG001' }).map((d) => d.signalName)).toEqual(['CartState', 'strict']);
    expect(guard.getDiagnostics({ severity: 'error' })).toHaveLength(1);
    expect(guard.getDiagnostics({ signalName: 'strict' })).toHaveLength(1);
    expect(guard.getSignalDiagnostics(guard.diagnostics()[0]!.signalId)).toHaveLength(guard.diagnostics().length - 1);
    expect(guard.getRegisteredSignals()).toEqual([{ name: 'CartState', mode: 'warn', created: 1 }, { name: 'strict', mode: 'throw', created: 1 }]);

    guard.clearDiagnostics();
    expect(guard.diagnostics()).toEqual([]);
    expect(guard.getStatistics()).toMatchObject({ mutations: 0, diagnostics: 0, blockedMutations: 0, topSignals: [] });
  });

  it('bounds history and says so once', () => {
    const { guard, run } = setup({ historyLimit: 3 });
    const s = run(() => guardedSignal({ n: 0 }));
    for (let i = 1; i <= 4; i++) s().n = i;
    expect(guard.diagnostics().map((d) => d.code)).toEqual(['NSG001', 'NSG001', 'NSG015']);
    for (let i = 5; i <= 9; i++) s().n = i;
    expect(guard.diagnostics().map((d) => d.code)).toEqual(['NSG001', 'NSG001', 'NSG001']);
  });

  it('bounds names', () => {
    const { guard, run } = setup();
    run(() => {
      for (let i = 0; i < 300; i++) guardedSignal({ n: 0 }, { name: `s${i}` })().n = 1;
      guardedSignal({ n: 0 }, { name: 's0' });
    });
    expect(guard.getRegisteredSignals()).toHaveLength(200);
    expect(guard.getRegisteredSignals()[0]).toMatchObject({ name: 's0', created: 2 });
    expect(guard.getStatistics().topSignals[0]).toEqual({ name: '(other)', count: 100 });
  });

  it('disable() stops reports but keeps blocking; enable() resumes', () => {
    const { guard, run } = setup();
    const warn = run(() => guardedSignal({ n: 0 }));
    const strict = run(() => guardedSignal({ n: 0 }, { mode: 'throw' }));
    guard.disable();
    expect(guard.enabled()).toBe(false);
    warn().n = 1;
    expect(() => (strict().n = 1)).toThrow(SignalMutationError);
    expect(guard.diagnostics()).toEqual([]);
    expect(guard.getStatistics().mutations).toBe(0);
    guard.enable();
    warn().n = 2;
    expect(guard.diagnostics()).toHaveLength(1);
  });

  it('cleans up with its injector while signals keep working', () => {
    const env = createEnvironmentInjector([provideSignalGuard({ console: false, dedupeMs: 0 })], TestBed.inject(EnvironmentInjector));
    const guard = env.get(SignalGuardService);
    const s = guard.signal({ n: 0 }, { name: 'x' });
    s().n = 1;
    env.destroy();
    s().n = 2;
    guard.enable();
    expect(guard.enabled()).toBe(false);
    expect(guard.diagnostics()).toEqual([]);
    expect(guard.getRegisteredSignals()).toEqual([]);
    s.set({ n: 3 });
    expect(s().n).toBe(3);
  });

  it('exports JSON and prints a summary', () => {
    const out = silenceConsole();
    const { guard, run } = setup();
    run(() => guardedSignal({ secretValue: 'x', n: 0 }, { name: 's' }))().n = 12345;
    const json = JSON.parse(guard.exportJSON({ pretty: true })) as { schemaVersion: number; diagnostics: unknown[]; statistics: { mutations: number } };
    expect(json).toMatchObject({ schemaVersion: 1, statistics: { mutations: 1 }, diagnostics: [{ code: 'NSG001' }] });
    expect(guard.exportJSON()).not.toContain('12345');
    guard.printSummary();
    expect(out.calls()).toHaveLength(3);
  });

  it('may be read by an effect that reacts to mutations made in reactive contexts', () => {
    const { guard, run } = setup();
    const s = run(() => guardedSignal({ list: [2, 1] }, { name: 'list' }));
    const sorted = computed(() => s().list.sort()[0]);
    const codes: number[] = [];
    run(() => effect(() => void codes.push(guard.diagnostics().length)));
    TestBed.tick();
    expect(sorted()).toBe(1);
    TestBed.tick();
    expect(codes).toEqual([0, 1]);
  });
});

describe('reporters', () => {
  it('supports several, with inject(), and isolates failures and recursion', () => {
    const out = silenceConsole();
    const TOKEN = new InjectionToken('t', { factory: () => 'injected' });
    const seen: SignalGuardDiagnostic[] = [];
    const tracked = signal(0);
    const names: string[] = [];
    TestBed.configureTestingModule({
      providers: [
        provideSignalGuard({ console: false, dedupeMs: 0 }),
        provideSignalGuardReporter({ report: () => { throw new Error('bad reporter'); } }),
        provideSignalGuardReporter({ report: () => void s().n++ } /* runs after `s` exists */),
        provideSignalGuardReporter(() => {
          names.push(inject(TOKEN));
          return { report: (d) => (tracked(), seen.push(d)) };
        }),
      ],
    });
    const s = TestBed.runInInjectionContext(() => guardedSignal({ n: 0 }, { name: 'r' }));
    const runs = vi.fn();
    const c = computed(() => (runs(), (s().n = 10)));
    c();
    tracked.set(1);
    c();
    expect(runs).toHaveBeenCalledTimes(1);
    expect(seen).toHaveLength(1);
    expect(Object.isFrozen(seen[0])).toBe(true);
    expect(s().n).toBe(11);
    expect(names).toEqual(['injected']);
    expect(out.calls()).toEqual(['[SignalGuard] A reporter failed:']);
  });

  it('drops findings another signal causes while reporting', () => {
    const { guard, run } = setup({});
    const other = run(() => guardedSignal({ n: 0 }, { name: 'other' }));
    const s = run(() => guardedSignal({ n: 0 }, { name: 's' }));
    TestBed.inject(SignalGuardService);
    s().n = 1;
    other().n = 1;
    expect(guard.diagnostics()).toHaveLength(2);
  });
});

describe('console reporter', () => {
  const mutate = (config: SignalGuardConfig, name = 'cart') => {
    const out = silenceConsole();
    const { run } = setup(config);
    const s = run(() => guardedSignal({ items: [1], when: new Date() }, { name }));
    s().items.push(1);
    void s().when;
    const strict = run(() => guardedSignal({ n: 1 }, { name, mode: 'throw' }));
    expect(() => (strict().n = 2)).toThrow();
    return out.calls();
  };

  it('groups by default', () => {
    const calls = mutate({ console: true });
    expect(calls).toHaveLength(3); // group, details, groupEnd
    expect(calls.join('\n')).toContain('[SignalGuard] WARNING NSG003: Array mutation detected (cart)');
    expect(calls.join('\n')).toContain('cart.update((current) => ({ ...current, items: [...current.items, newItem] }));');
  });

  it('supports plain, expanded, level, code and name filters', () => {
    expect(mutate({ console: { format: 'plain' } })).toHaveLength(1);
    TestBed.resetTestingModule();
    expect(mutate({ console: { collapsed: false, level: 'info' } })).toHaveLength(6);
    TestBed.resetTestingModule();
    expect(mutate({ console: { format: 'plain', codes: ['NSG012'] } })[0]).toContain('ERROR NSG012');
    TestBed.resetTestingModule();
    expect(mutate({ console: { format: 'plain', signals: ['other', /^x/] } })).toEqual([]);
    TestBed.resetTestingModule();
    expect(mutate({ console: { format: 'plain', signals: [/^ca/g] } })).toHaveLength(1);
    TestBed.resetTestingModule();
    expect(mutate({ console: { enabled: false } })).toEqual([]);
  });
});
