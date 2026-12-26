import type { InjectionToken, Injector } from '@angular/core';
import type { CollectionGuard } from './engine';

/** Version of the diagnostic and export format. */
export const DIAGNOSTIC_SCHEMA_VERSION = 1;

/**
 * - `warn`: report mutations and let them happen.
 * - `throw`: reject mutations with a `SignalMutationError` before anything changes.
 * - `freeze`: store deeply frozen data; the JavaScript engine rejects mutations.
 * - `off`: a plain Angular signal.
 */
export type SignalGuardMode = 'warn' | 'throw' | 'freeze' | 'off';

/**
 * - `shared`: keep the object you pass in. Changes through your own reference are not observable.
 * - `clone`: store a copy of plain data, so outside references cannot reach the signal value.
 */
export type SignalGuardOwnership = 'shared' | 'clone';

export type SignalGuardSeverity = 'info' | 'warning' | 'error';

/** How certain the library is about a finding. */
export type SignalGuardConfidence = 'confirmed' | 'inferred' | 'unknown';

export type SignalGuardCode =
  | 'NSG001'
  | 'NSG002'
  | 'NSG003'
  | 'NSG004'
  | 'NSG005'
  | 'NSG006'
  | 'NSG007'
  | 'NSG008'
  | 'NSG009'
  | 'NSG010'
  | 'NSG011'
  | 'NSG012'
  | 'NSG013'
  | 'NSG014'
  | 'NSG015';

/** A sanitized finding. It never contains state values. */
export interface SignalGuardDiagnostic {
  readonly schemaVersion: number;
  readonly code: SignalGuardCode;
  readonly title: string;
  readonly severity: SignalGuardSeverity;
  readonly confidence: SignalGuardConfidence;
  readonly signalId: string;
  readonly signalName?: string;
  readonly operation?: string;
  readonly path?: string;
  /** For NSG012 (blocked): the code the mutation would have had in `warn` mode. */
  readonly relatedCode?: SignalGuardCode;
  readonly message: string;
  readonly suggestions: readonly string[];
  readonly timestamp: number;
  readonly stack?: string;
}

export interface SignalGuardPrivacyConfig {
  /** Property names hidden from paths and suggestions (case-insensitive substrings), added to the built-in list. */
  redactKeys?: readonly string[];
  /** Final say over a sanitized path. If it throws or returns a non-string, the path becomes `[unavailable]`. */
  sanitizePath?: (path: string) => string;
}

export interface SignalGuardFrequencyConfig {
  /** Default `false`. */
  enabled?: boolean;
  /** Write attempts allowed within the window. Default 100. */
  threshold?: number;
  /** Default 1000. */
  windowMs?: number;
}

/** Settings shared by a single signal and the application-wide configuration. */
export interface SignalGuardSettings {
  /** Default `true`. `false` is the same as `mode: 'off'`. */
  enabled?: boolean;
  /** Keep the guard active in production builds. Default `false`. */
  productionEnabled?: boolean;
  /** Default `'warn'`. */
  mode?: SignalGuardMode;
  /** Guard nested objects and arrays. Default `true`. */
  deep?: boolean;
  /** Deepest nesting level that is guarded. Default 20. */
  maxDepth?: number;
  /** Default `'shared'`, or `'clone'` in `freeze` mode. */
  ownership?: SignalGuardOwnership;
  /** Change the severity of a diagnostic code, or turn it off. Never affects what `throw` mode blocks. */
  rules?: Partial<Record<SignalGuardCode, SignalGuardSeverity | 'off'>>;
  /** Paths that may be mutated on purpose, for example `'$.cache'` or `'$.rows[*].ui'`. Includes everything below them. */
  ignorePaths?: readonly string[];
  /** Record a stack trace with each diagnostic. Default `false`. */
  captureStack?: boolean;
  /** Report the same finding at most once in this period. Default 1000; 0 reports every one. */
  dedupeMs?: number;
  updateFrequency?: SignalGuardFrequencyConfig;
  /** Map and Set support: pass `collectionGuard`. */
  collections?: CollectionGuard;
  privacy?: SignalGuardPrivacyConfig;
  onDiagnostic?: (diagnostic: SignalGuardDiagnostic) => void;
}

export interface GuardedSignalOptions<T> extends SignalGuardSettings {
  /** Shown in diagnostics; also passed to Angular as `debugName`. */
  name?: string;
  /** Angular's equality function. Called exactly as Angular calls it. */
  equal?: (previous: T, current: T) => boolean;
  /** Print this signal's diagnostics to the console. Default `true`. */
  console?: boolean;
  /** Finds the `provideSignalGuard()` configuration when the signal is created outside an injection context. */
  injector?: Injector;
}

/** @internal What the engine needs from `provideSignalGuard()`. */
export interface Hub {
  readonly config: SignalGuardSettings;
  readonly active: boolean;
  register(name: string, mode: SignalGuardMode): void;
  /** One observed mutation, before de-duplication. */
  mutation(code: SignalGuardCode, blocked: boolean): void;
  /** A finding that was suppressed as a repeat. */
  repeat(code: SignalGuardCode, signal: string): void;
  report(diagnostic: SignalGuardDiagnostic, print: boolean): void;
}

/** @internal */
export type HubToken = InjectionToken<Hub>;
