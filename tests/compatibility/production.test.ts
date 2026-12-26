import { enableProdMode, isDevMode } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { describe, expect, it, vi } from 'vitest';
import { SignalGuardService, SignalMutationError, guardedReadonly, guardedSignal, immutableSignal, provideSignalGuard } from 'wisen-ngsignalguard';
import { silenceConsole } from '../helpers';

// Vitest isolates test files, so production mode only affects this file.
enableProdMode();

describe('production mode', () => {
  it('returns a plain signal: same references, no proxy, no output, native mutation', () => {
    expect(isDevMode()).toBe(false);
    const out = silenceConsole();
    const RealProxy = globalThis.Proxy;
    let proxies = 0;
    const counting = new RealProxy(RealProxy, { construct: (t, args) => (proxies++, Reflect.construct(t, args) as object) });
    const value = { a: { n: 1 } };
    const onDiagnostic = vi.fn();
    for (const mode of ['warn', 'throw', 'freeze'] as const) {
      globalThis.Proxy = counting;
      const s = guardedSignal(value, { mode, onDiagnostic });
      s().a.n++;
      s.set(s());
      globalThis.Proxy = RealProxy; // Vitest itself creates proxies.
      expect(s()).toBe(value);
      expect(guardedReadonly(s)).toBe(s);
    }
    expect(value.a.n).toBe(4);
    expect(proxies).toBe(0);
    expect(onDiagnostic).not.toHaveBeenCalled();
    expect(out.calls()).toEqual([]);
  });

  it('guards only with productionEnabled, locally or for the application', () => {
    const local = guardedSignal({ n: 1 }, { productionEnabled: true, mode: 'throw' });
    expect(() => (local().n = 2)).toThrow(SignalMutationError);
    TestBed.configureTestingModule({ providers: [provideSignalGuard({ productionEnabled: true, console: false })] });
    TestBed.runInInjectionContext(() => guardedSignal({ n: 1 }))().n = 2;
    expect(TestBed.inject(SignalGuardService).diagnostics()).toHaveLength(1);
  });

  it('keeps the immutableSignal guarantee', () => {
    const s = immutableSignal({ a: { n: 1 } });
    expect(() => ((s() as { a: { n: number } }).a.n = 2)).toThrow(TypeError);
  });
});
