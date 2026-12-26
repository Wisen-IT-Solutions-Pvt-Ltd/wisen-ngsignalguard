# Guard modes

| | `warn` | `throw` | `freeze` | `off` |
|---|---|---|---|---|
| Mutation happens | yes | no | no | yes |
| Error | none | `SignalMutationError` | `TypeError` | none |
| Diagnostic for a mutation | yes | NSG012 | no | no |
| Update diagnostics (NSG005 to NSG010) | yes | yes | yes | no |
| Uses Proxy | yes | yes | no | no |
| Copies the value | no | no | yes, by default | no |
| `structuredClone(state())` | needs `snapshot()` | needs `snapshot()` | works | works |

The mode is fixed when the signal is created.

## warn

The default. JavaScript behaves as without the guard; you only get told. The guard does not notify, repair or copy.

## throw

The error is thrown before the change, so the state stays as it was, also for `splice()` or `sort()`. The error has `code` (`'NSG012'`), `relatedCode` (such as `'NSG003'`), `signalName`, `path` and `operation`, and contains no values.

The error is not printed as well, because it is already thrown. If something swallows it, look at `SignalGuardService.diagnostics()`.

## freeze

The value is copied, and the copy is deeply frozen. JavaScript modules run in strict mode, so a write throws a `TypeError`. In sloppy-mode scripts it is ignored silently.

- Your own object is not frozen. `ownership: 'shared'` freezes it in place, with everything it references.
- Objects that were frozen by this library before are reused, so unchanged parts keep their references.
- Setting the same outside object twice stores two copies, and therefore notifies twice.
- Map, Set, Date and class instances are neither copied nor frozen.

## off

Returns `signal(value)`. This is also what you get in production, for every mode, unless `productionEnabled` is set.

`SignalGuardService.disable()` is different: it stops reports, but existing proxies and frozen objects stay, and `throw` keeps blocking.
