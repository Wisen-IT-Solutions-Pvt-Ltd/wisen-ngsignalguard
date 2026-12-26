# Changelog

All notable changes to this project are documented here. The format follows [Keep a Changelog](https://keepachangelog.com/en/1.1.0/), and the project uses [Semantic Versioning](https://semver.org/).

## [0.1.0] - 2026-12-26

First release. *Catch signal mutations before they become reactive bugs.*

### Added

- `guardedSignal()`: a native Angular `WritableSignal` that detects direct, nested and array mutations, with exact paths and immutable code examples.
- Modes `warn`, `throw` (`SignalMutationError`), `freeze` and `off`; ownership `shared` and `clone`.
- Update diagnostics: same-reference updates, mutable update callbacks, equality-suppressed updates, reentrant writes and, opt-in, high-frequency writes.
- Stale-reference hints that take structural sharing into account.
- `guardedReadonly()` for `input()`, `computed()`, store and resource signals.
- `immutableSignal()`: deeply frozen in development and production, with `DeepReadonly` types.
- `patchSignal()`, `snapshot()` and `unguard()`.
- `collectionGuard` for Map and Set.
- `provideSignalGuard()`, `SignalGuardService` (history, statistics, filters, JSON export), console reporter and `provideSignalGuardReporter()`.
- Diagnostic codes NSG001 to NSG015 with severity, confidence, `rules` and `ignorePaths`.
- Privacy by default: no values, redacted property names, stack traces only on request.
- Playground with 21 scenarios.

### Verified

- Angular 20.3.36, 21.2.28 (TypeScript 5.9.3) and 22.3.4 (TypeScript 6.0.3): all tests against the installed package, type-check and production build.
- Zoneless change detection, concurrent server rendering and hydration.

### Known limitations

- Changes through the original object reference are not detected with `ownership: 'shared'`.
- Guarded values are proxies in development, so they are not `===` to the original objects.
- `guardedSignal` alone adds 5.8 KB gzipped, above the 4 KB design target.

See [docs/limitations.md](docs/limitations.md).

[0.1.0]: https://github.com/Wisen-IT-Solutions-Pvt-Ltd/wisen-ngsignalguard/releases/tag/v0.1.0
