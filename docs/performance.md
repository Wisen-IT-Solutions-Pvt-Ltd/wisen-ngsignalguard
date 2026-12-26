# Performance

Measured on 2026-12-26 with Node 24.18, Angular 20.3.36 and an Intel Core i7-10870H. Raw data: `reports/benchmark.json`, `reports/size.json`. Run `npm run build`, then `npm run benchmark` and `npm run size` for your own numbers.

## Development mode

Median per operation.

| Operation | `signal` | `warn` | `throw` | `freeze` | `immutableSignal` |
|---|---|---|---|---|---|
| Primitive read | 5 ns | 6 ns | 5 ns | 6 ns | 5 ns |
| Primitive write | 11 ns | 30 ns | 27 ns | 27 ns | 68 ns |
| `s().count` | 5 ns | 48 ns | 51 ns | 9 ns | 10 ns |
| Read four levels deep | 11 ns | 407 ns | 351 ns | 20 ns | 22 ns |
| `update()` with a new object | 39 ns | 5.2 µs | 5.1 µs | 2.7 µs | 3.4 µs |
| Create a signal, outside an injection context | 0.09 µs | 23 µs | 24 µs | 36 µs | 17 µs |

| 10,000 rows with two objects each | `signal` | `warn` | `immutableSignal` |
|---|---|---|---|
| Create | under 0.01 ms | 0.02 ms | 75 ms |
| First full read | 0.18 ms | 27 ms | 1 ms |
| Later full reads | 0.14 ms | 9 ms | 1 ms |
| Append one row immutably | 0.03 ms | 5.6 ms | 7.3 ms |

| One detected mutation | Time |
|---|---|
| Repeat, not reported again | 2 to 3 µs |
| Reported to a callback | 7 to 13 µs |
| Reported with a stack trace | 31 to 41 µs |
| Rejected in `throw` mode | 19 µs |

Very large lists that are read completely on every render are where you may notice the guard. Use `deep: false`, `mode: 'freeze'` or `mode: 'off'` for them.

## Production mode

| | Time |
|---|---|
| `signal(value)` | 0.05 µs |
| `guardedSignal(value)` | 0.11 to 0.12 µs |

After creation it is the native signal, so reads and writes cost the same. If some `provideSignalGuard({ productionEnabled: true })` exists, creating a guarded signal outside an injection context costs about 17 µs, because Angular's `inject()` throws there and the library catches it.

## Memory

A native signal holding `{ a: 1 }` takes about 0.5 KB, a guarded one 1.7 KB. Each row read through the guard, with two objects, adds about 0.4 KB. The heap did not grow over 200,000 updates and mutations. Replaced states can be garbage-collected; a test verifies it.

Proxies are created on first read and kept in `WeakMap`s. Frequency detection keeps at most `threshold` timestamps. There are no timers, snapshots or deep comparisons.

## Bundle size

Gzipped JavaScript added to a minimal zoneless app built by the Angular CLI in production mode.

| Imports | Bytes | Target |
|---|---|---|
| `immutableSignal`, `patchSignal` | 689 | |
| `guardedSignal` | 5,901 | 4,096, not met |
| `guardedSignal`, `collectionGuard` | 6,398 | |
| `guardedSignal`, `provideSignalGuard` | 7,624 | |
| Everything | 8,497 | 10,240, met |

About a third of the minified core is diagnostic text and fix examples. `npm run size` fails when a size grows past its budget.
