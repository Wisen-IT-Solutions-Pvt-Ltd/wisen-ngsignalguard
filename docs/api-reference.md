# API reference

## Signals

```typescript
function guardedSignal<T>(initialValue: T, options?: GuardedSignalOptions<T>): WritableSignal<T>;
function guardedReadonly<T>(source: Signal<T>, options?: GuardedSignalOptions<T>): Signal<T>;
function immutableSignal<T>(initialValue: T, options?: ImmutableSignalOptions<T>): WritableSignal<DeepReadonly<T>>;
```

`GuardedSignalOptions` is described in [configuration](configuration.md). `ImmutableSignalOptions` has `name`, `equal` and `ownership`.

## Values

```typescript
function patchSignal<T extends object>(target: WritableSignal<T>, patch: Partial<T> | ((current: T) => Partial<T>)): void;
function snapshot<T>(value: T): T;
function unguard<T>(value: T): T;
```

- `snapshot` copies plain objects and arrays deeply, without proxies and not frozen. Other objects are kept by reference. Works for any value.
- `unguard` returns the original object of a guarded value, or the value itself. It is shallow, and meant for comparisons. Changing the result bypasses the guard.

## Providers

```typescript
function provideSignalGuard(config?: SignalGuardConfig): EnvironmentProviders;
function provideSignalGuardReporter(reporter: SignalGuardReporter | (() => SignalGuardReporter)): EnvironmentProviders;

interface SignalGuardReporter {
  report(diagnostic: SignalGuardDiagnostic): void;
}
```

Reporters need `provideSignalGuard()` in the same or a child injector. Factories run in an injection context at the first diagnostic.

## SignalGuardService

Available where `provideSignalGuard()` is configured.

| Member | Type |
|---|---|
| `diagnostics` | `Signal<readonly SignalGuardDiagnostic[]>`, oldest first |
| `latestDiagnostic` | `Signal<SignalGuardDiagnostic \| undefined>` |
| `statistics` | `Signal<SignalGuardStatistics>`, updated when a diagnostic is stored |
| `enabled` | `Signal<boolean>` |
| `signal(value, options?)` | Creates a guarded signal with this configuration, anywhere |
| `getDiagnostics(filter?)` | Filter by `code` (also matches `relatedCode`), `severity`, `signalId`, `signalName` |
| `getSignalDiagnostics(signalId)` | Diagnostics of one signal |
| `getStatistics()` | Current totals, including repeats since the last stored diagnostic |
| `getRegisteredSignals()` | `{ name, mode, created }[]`, at most 200 names |
| `exportJSON({ pretty }?)` | `{ schemaVersion, exportedAt, statistics, diagnostics }` |
| `printSummary()` | Statistics as console tables |
| `clearDiagnostics()` | Clears history and statistics |
| `enable()` / `disable()` | Turns reporting on or off; blocking is not affected |

When its injector is destroyed, the service clears its data. Signals that still exist keep working without reports.

### SignalGuardStatistics

`mutations`, `directMutations`, `nestedMutations`, `arrayMutations`, `collectionMutations`, `staleMutations`, `blockedMutations`, `sameReferenceUpdates`, `mutableUpdates`, `equalitySuppressions`, `reentrantUpdates`, `highFrequencyWarnings`, `diagnostics`, `repeats`, `topSignals`, `topCodes`.

Mutation counts include repeats and mutations inside update callbacks. The top lists have five entries. After 200 different signal names, further ones are counted as `(other)`.

## Diagnostics

```typescript
interface SignalGuardDiagnostic {
  readonly schemaVersion: number; // 1
  readonly code: SignalGuardCode;
  readonly title: string;
  readonly severity: 'info' | 'warning' | 'error';
  readonly confidence: 'confirmed' | 'inferred' | 'unknown';
  readonly signalId: string;
  readonly signalName?: string;
  readonly operation?: string;
  readonly path?: string;
  readonly relatedCode?: SignalGuardCode;
  readonly message: string;
  readonly suggestions: readonly string[];
  readonly timestamp: number;
  readonly stack?: string;
}

function formatDiagnostic(diagnostic: SignalGuardDiagnostic): string;

class SignalMutationError extends Error {
  readonly code: SignalGuardCode; // 'NSG012'
  readonly relatedCode: SignalGuardCode;
  readonly signalName: string | undefined;
  readonly path: string;
  readonly operation: string;
}
```

Codes are stable. Texts may change in any release.

## Types

`DeepReadonly`, `GuardedSignalOptions`, `ImmutableSignalOptions`, `RegisteredSignal`, `SignalGuardCode`, `SignalGuardConfidence`, `SignalGuardConfig`, `SignalGuardConsoleConfig`, `SignalGuardDiagnostic`, `SignalGuardDiagnosticFilter`, `SignalGuardFrequencyConfig`, `SignalGuardMode`, `SignalGuardOwnership`, `SignalGuardPrivacyConfig`, `SignalGuardReporter`, `SignalGuardSettings`, `SignalGuardSeverity`, `SignalGuardStatistics`.

## collectionGuard

A value for the `collections` option. See [collection support](collection-support.md).
