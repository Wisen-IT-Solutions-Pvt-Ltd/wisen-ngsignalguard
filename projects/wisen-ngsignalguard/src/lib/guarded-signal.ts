import { computed, inject, InjectionToken, isDevMode, signal, type Signal, type WritableSignal } from '@angular/core';
import { GuardEngine, type EngineConfig } from './engine';
import type { GuardedSignalOptions, Hub, HubToken } from './models';

/** @internal Provided by `provideSignalGuard()`. */
export const HUB: HubToken = /* @__PURE__ */ new InjectionToken<Hub>('SignalGuardHub');

/**
 * @internal Set once any `provideSignalGuard({ productionEnabled: true })` exists.
 * Only a shortcut: until then a production build can skip the injector lookup,
 * which is slow outside an injection context. It never carries configuration.
 */
export const production = { possible: false };

function findHub(options: GuardedSignalOptions<never>): Hub | null {
  if (options.injector) return options.injector.get(HUB, null, { optional: true });
  try {
    return inject(HUB, { optional: true });
  } catch {
    // Not in an injection context: use the local options and the defaults.
    return null;
  }
}

/** Resolves the configuration (local > injector > defaults); `null` means the guard is off. */
function createEngine<T>(options: GuardedSignalOptions<T>, readonly = false): GuardEngine | null {
  if (options.enabled === false || options.mode === 'off') return null;
  if (!isDevMode() && !options.productionEnabled && !production.possible) return null;
  const hub = findHub(options);
  const c: EngineConfig = { mode: 'warn', maxDepth: 20, dedupeMs: 1000 };
  for (const source of [hub?.config, options]) {
    for (const [key, value] of Object.entries(source ?? {})) if (value !== undefined) (c as Record<string, unknown>)[key] = value;
  }
  if (c.enabled === false || c.mode === 'off' || !(isDevMode() || c.productionEnabled)) return null;
  // Invalid values fall back to the safe default instead of breaking the application.
  if (c.mode !== 'throw' && c.mode !== 'freeze') c.mode = 'warn';
  if (!(c.maxDepth! >= 0)) c.maxDepth = 20;
  if (!(c.dedupeMs! >= 0)) c.dedupeMs = 1000;
  c.readonly = readonly;
  return new GuardEngine(c, hub, !readonly && !!options.equal);
}

const nativeOptions = <T>(o: GuardedSignalOptions<T>) => ({ ...(o.equal && { equal: o.equal }), ...(o.name !== undefined && { debugName: o.name }) });

/**
 * An Angular `signal()` that reports or blocks direct mutations of its value.
 *
 * The result is a real Angular signal whose own `set` and `update` are
 * observed. In production builds (and in `off` mode) it is exactly
 * `signal(initialValue)`, unless `productionEnabled` is set.
 *
 * In `warn` and `throw` mode, objects and arrays are read through a Proxy, so
 * `guardedSignal(obj)() !== obj`. Compare with `unguard()` when you need to.
 */
export function guardedSignal<T>(initialValue: T, options: GuardedSignalOptions<T> = {}): WritableSignal<T> {
  const engine = createEngine(options);
  const native = nativeOptions(options);
  if (!engine) return signal(initialValue, native);

  const equal = options.equal;
  if (equal) native.equal = (a, b) => (engine.equalResult = equal(a, b));
  const first = engine.root(initialValue) as T;
  const s = signal(first, native);
  engine.adopt(first);

  const set = s.set.bind(s) as (value: unknown) => void;
  const update = s.update.bind(s) as (updater: (value: unknown) => unknown) => void;
  s.set = (value) => engine.set(value, set);
  s.update = (updater) => engine.update(updater as (value: unknown) => unknown, update);
  return s;
}

/**
 * A read-only, guarded view of any signal: `input()`, `computed()`, a store
 * selector or a resource value. Mutations made through the view are reported
 * or blocked; dependency tracking is Angular's own (`computed()`).
 *
 * Returns the source signal itself when the guard is off.
 */
export function guardedReadonly<T>(source: Signal<T>, options: GuardedSignalOptions<T> = {}): Signal<T> {
  const engine = createEngine(options, true);
  if (!engine) return source;
  return computed(() => {
    const value = engine.root(source()) as T;
    engine.adopt(value);
    return value;
  }, nativeOptions(options));
}
