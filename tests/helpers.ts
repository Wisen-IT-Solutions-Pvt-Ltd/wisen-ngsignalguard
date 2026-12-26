import { vi } from 'vitest';
import { guardedSignal, type GuardedSignalOptions, type SignalGuardDiagnostic } from 'wisen-ngsignalguard';

/** A guarded signal that collects its diagnostics instead of printing them. */
export function guarded<T>(value: T, options: GuardedSignalOptions<T> = {}) {
  const seen: SignalGuardDiagnostic[] = [];
  const state = guardedSignal(value, { dedupeMs: 0, console: false, onDiagnostic: (d) => seen.push(d), ...options });
  return { state, seen, codes: () => seen.map((d) => d.code) };
}

export function silenceConsole() {
  const spies = (['log', 'info', 'warn', 'error', 'group', 'groupCollapsed', 'groupEnd', 'table'] as const).map((m) => vi.spyOn(console, m).mockImplementation(() => undefined).mockClear());
  return { calls: () => spies.flatMap((s) => s.mock.calls as unknown[][]).map((c) => String(c[0])) };
}
