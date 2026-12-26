import { computed, inject, Injectable, InjectionToken, Injector, signal, type OnDestroy, type WritableSignal } from '@angular/core';
import { createDiagnostic, positive } from './engine';
import { details, formatDiagnostic, headline } from './format';
import { guardedSignal } from './guarded-signal';
import {
  DIAGNOSTIC_SCHEMA_VERSION,
  type GuardedSignalOptions,
  type Hub,
  type SignalGuardCode,
  type SignalGuardDiagnostic,
  type SignalGuardMode,
  type SignalGuardSettings,
  type SignalGuardSeverity,
} from './models';

export interface SignalGuardConsoleConfig {
  /** Default `true`. */
  enabled?: boolean;
  /** `'grouped'` (default) uses console groups; `'plain'` prints one message. */
  format?: 'grouped' | 'plain';
  /** Start groups collapsed. Default `true`. */
  collapsed?: boolean;
  /** Lowest severity to print. Default `'warning'`. */
  level?: SignalGuardSeverity;
  /** Print only these codes. Naming NSG012 also prints blocked mutations, which are thrown anyway. */
  codes?: readonly SignalGuardCode[];
  /** Print only signals with one of these names. */
  signals?: readonly (string | RegExp)[];
}

/** Application-wide settings for `provideSignalGuard()`. */
export interface SignalGuardConfig extends SignalGuardSettings {
  /** Diagnostics kept in memory. Default 100, at most 10,000. */
  historyLimit?: number;
  console?: boolean | SignalGuardConsoleConfig;
}

/** Receives sanitized, frozen diagnostics. Exceptions are caught and logged. */
export interface SignalGuardReporter {
  report(diagnostic: SignalGuardDiagnostic): void;
}

/**
 * Totals since the application started or `clearDiagnostics()` was called.
 * Only guarded signals that found this configuration are counted.
 */
export interface SignalGuardStatistics {
  /** Every observed mutation, including repeats that were not reported again. */
  readonly mutations: number;
  readonly directMutations: number;
  readonly nestedMutations: number;
  readonly arrayMutations: number;
  readonly collectionMutations: number;
  readonly staleMutations: number;
  readonly blockedMutations: number;
  readonly sameReferenceUpdates: number;
  readonly mutableUpdates: number;
  readonly equalitySuppressions: number;
  readonly reentrantUpdates: number;
  readonly highFrequencyWarnings: number;
  /** Findings, including repeats. */
  readonly diagnostics: number;
  /** Findings not reported because of `dedupeMs`. */
  readonly repeats: number;
  readonly topSignals: readonly { readonly name: string; readonly count: number }[];
  readonly topCodes: readonly { readonly code: string; readonly count: number }[];
}

export interface SignalGuardDiagnosticFilter {
  code?: SignalGuardCode;
  severity?: SignalGuardSeverity;
  signalId?: string;
  signalName?: string;
}

/** Guarded signals created under one name. No signal is referenced. */
export interface RegisteredSignal {
  readonly name: string;
  readonly mode: SignalGuardMode;
  readonly created: number;
}

export const CONFIG = /* @__PURE__ */ new InjectionToken<SignalGuardConfig>('SignalGuardConfig');
export const REPORTERS = /* @__PURE__ */ new InjectionToken<readonly SignalGuardReporter[]>('SignalGuardReporters');

const LEVELS = { info: 0, warning: 1, error: 2 };
const MAX_NAMES = 200;
const OTHER = '(other)';

const bump = (map: Map<string, number>, key: string) => {
  const k = map.has(key) || map.size < MAX_NAMES ? key : OTHER;
  map.set(k, (map.get(k) ?? 0) + 1);
};
const top = (map: Map<string, number>) => [...map].sort((a, b) => b[1] - a[1]).slice(0, 5);

/** Diagnostics and statistics of one application. Provided by `provideSignalGuard()`. */
@Injectable()
export class SignalGuardService implements Hub, OnDestroy {
  private readonly injector = inject(Injector);
  /** @internal */
  readonly config: SignalGuardSettings;
  private readonly consoleConfig: SignalGuardConsoleConfig;
  private readonly limit: number;

  private readonly _diagnostics = signal<readonly SignalGuardDiagnostic[]>([]);
  private readonly _enabled = signal(true);
  private readonly names = new Map<string, number>();
  private readonly codes = new Map<string, number>();
  private readonly mutations = new Map<string, number>();
  private readonly signals = new Map<string, RegisteredSignal>();
  private blocked = 0;
  private repeats = 0;
  private overflowed = false;
  private reporting = false;
  private destroyed = false;
  /** @internal Plain copy of `enabled`, readable without tracking. */
  active = true;

  /** Retained diagnostics, oldest first. */
  readonly diagnostics = this._diagnostics.asReadonly();
  readonly latestDiagnostic = computed(() => this._diagnostics().at(-1));
  /** Changes when a diagnostic is stored or cleared; repeats in between are included at the next change. */
  readonly statistics = computed(() => (this._diagnostics(), this.getStatistics()));
  readonly enabled = this._enabled.asReadonly();

  constructor() {
    const { historyLimit, console: c, ...settings } = inject(CONFIG);
    this.config = settings;
    this.limit = positive(historyLimit, 100, 10_000);
    this.consoleConfig = typeof c === 'object' ? c : { enabled: c !== false };
  }

  /** Creates a guarded signal with this configuration, also outside an injection context. */
  signal<T>(initialValue: T, options: Omit<GuardedSignalOptions<T>, 'injector'> = {}): WritableSignal<T> {
    return guardedSignal(initialValue, { ...options, injector: this.injector });
  }

  getDiagnostics(filter: SignalGuardDiagnosticFilter = {}): readonly SignalGuardDiagnostic[] {
    return this._diagnostics().filter(
      (d) =>
        (!filter.code || d.code === filter.code || d.relatedCode === filter.code) &&
        (!filter.severity || d.severity === filter.severity) &&
        (!filter.signalId || d.signalId === filter.signalId) &&
        (!filter.signalName || d.signalName === filter.signalName),
    );
  }

  getSignalDiagnostics(signalId: string): readonly SignalGuardDiagnostic[] {
    return this.getDiagnostics({ signalId });
  }

  /** Current totals, including repeats that did not change a signal. */
  getStatistics(): SignalGuardStatistics {
    const m = (code: string) => this.mutations.get(code) ?? 0;
    const c = (code: string) => this.codes.get(code) ?? 0;
    const sum = (map: Map<string, number>) => [...map.values()].reduce((a, b) => a + b, 0);
    return Object.freeze({
      mutations: sum(this.mutations),
      directMutations: m('NSG001'),
      nestedMutations: m('NSG002'),
      arrayMutations: m('NSG003'),
      collectionMutations: m('NSG004'),
      staleMutations: m('NSG008'),
      blockedMutations: this.blocked,
      sameReferenceUpdates: c('NSG005'),
      mutableUpdates: c('NSG006'),
      equalitySuppressions: c('NSG007'),
      reentrantUpdates: c('NSG010'),
      highFrequencyWarnings: c('NSG009'),
      diagnostics: sum(this.codes),
      repeats: this.repeats,
      topSignals: top(this.names).map(([name, count]) => ({ name, count })),
      topCodes: top(this.codes).map(([code, count]) => ({ code, count })),
    });
  }

  /** Names of guarded signals created with this configuration (at most 200 names). */
  getRegisteredSignals(): readonly RegisteredSignal[] {
    return [...this.signals.values()];
  }

  /** Clears the history and resets the statistics. */
  clearDiagnostics(): void {
    for (const map of [this.names, this.codes, this.mutations]) map.clear();
    this.blocked = this.repeats = 0;
    this.overflowed = false;
    this._diagnostics.set([]);
  }

  /** Sanitized diagnostics and statistics as JSON. Nothing is sent anywhere. */
  exportJSON(options: { pretty?: boolean } = {}): string {
    return JSON.stringify(
      { schemaVersion: DIAGNOSTIC_SCHEMA_VERSION, exportedAt: new Date().toISOString(), statistics: this.getStatistics(), diagnostics: this._diagnostics() },
      null,
      options.pretty ? 2 : undefined,
    );
  }

  /** Prints the statistics with `console.table`. */
  printSummary(): void {
    const { topSignals, topCodes, ...totals } = this.getStatistics();
    console.table(totals);
    console.table(topSignals);
    console.table(topCodes);
  }

  enable(): void {
    this.toggle(!this.destroyed);
  }

  /** Stops reporting. Existing guards stay in place, and `throw` and `freeze` keep blocking. */
  disable(): void {
    this.toggle(false);
  }

  private toggle(on: boolean): void {
    this.active = on;
    this._enabled.set(on);
  }

  ngOnDestroy(): void {
    this.destroyed = true;
    this.disable();
    this.clearDiagnostics();
    this.signals.clear();
  }

  /** @internal */
  register(name: string, mode: SignalGuardMode): void {
    const known = this.signals.get(name);
    if (known || (this.signals.size < MAX_NAMES && !this.destroyed)) this.signals.set(name, { name, mode, created: (known?.created ?? 0) + 1 });
  }

  /** @internal */
  mutation(code: SignalGuardCode, blocked: boolean): void {
    if (!this.active) return;
    bump(this.mutations, code);
    if (blocked) this.blocked++;
  }

  /** @internal */
  repeat(code: SignalGuardCode, name: string): void {
    this.repeats++;
    bump(this.codes, code);
    bump(this.names, name);
  }

  /** @internal */
  report(d: SignalGuardDiagnostic, print: boolean): void {
    // Findings caused by a reporter are dropped, so reporters cannot recurse.
    if (this.reporting) return;
    bump(this.codes, d.code);
    bump(this.names, d.signalName ?? '(unnamed)');
    const added = [d];
    if (!this.overflowed && this._diagnostics().length >= this.limit) {
      this.overflowed = true;
      added.push(
        createDiagnostic({ code: 'NSG015', severity: 'info', confidence: 'confirmed', signalId: '-', message: `More than ${this.limit} diagnostics were recorded; the oldest are discarded. Raise historyLimit to keep more.` }),
      );
    }
    this._diagnostics.update((list) => [...list, ...added].slice(-this.limit));

    this.reporting = true;
    try {
      if (print) this.print(d);
      for (const reporter of this.injector.get(REPORTERS, [])) {
        try {
          reporter.report(d);
        } catch (e) {
          console.error('[SignalGuard] A reporter failed:', e);
        }
      }
    } finally {
      this.reporting = false;
    }
  }

  private print(d: SignalGuardDiagnostic): void {
    const c = this.consoleConfig;
    if (c.enabled === false || LEVELS[d.severity] < LEVELS[c.level ?? 'warning']) return;
    if (c.codes ? !c.codes.includes(d.code) : d.code === 'NSG012') return;
    const name = d.signalName ?? '';
    if (c.signals && !c.signals.some((s) => (typeof s === 'string' ? s === name : name.search(s) >= 0))) return;
    const log = d.severity === 'error' ? console.error : d.severity === 'warning' ? console.warn : console.info;
    if (c.format === 'plain') {
      log.call(console, formatDiagnostic(d));
      return;
    }
    console[c.collapsed === false ? 'group' : 'groupCollapsed'](`${headline(d)}${d.signalName ? ` (${d.signalName})` : ''}`);
    log.call(console, details(d));
    console.groupEnd();
  }
}
