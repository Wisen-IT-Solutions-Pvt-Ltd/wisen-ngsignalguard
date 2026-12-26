export { guardedReadonly, guardedSignal } from './lib/guarded-signal';
export { immutableSignal, patchSignal, type DeepReadonly, type ImmutableSignalOptions } from './lib/immutable';
export { snapshot, unguard } from './lib/plain';
export { collectionGuard } from './lib/collections';
export { SignalMutationError } from './lib/error';
export { formatDiagnostic } from './lib/format';
export { provideSignalGuard, provideSignalGuardReporter } from './lib/providers';
export {
  SignalGuardService,
  type RegisteredSignal,
  type SignalGuardConfig,
  type SignalGuardConsoleConfig,
  type SignalGuardDiagnosticFilter,
  type SignalGuardReporter,
  type SignalGuardStatistics,
} from './lib/service';
export type {
  GuardedSignalOptions,
  SignalGuardCode,
  SignalGuardConfidence,
  SignalGuardDiagnostic,
  SignalGuardFrequencyConfig,
  SignalGuardMode,
  SignalGuardOwnership,
  SignalGuardPrivacyConfig,
  SignalGuardSettings,
  SignalGuardSeverity,
} from './lib/models';
