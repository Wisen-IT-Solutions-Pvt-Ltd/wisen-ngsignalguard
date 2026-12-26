# Limitations

## Not detected

- **Changes through the original reference** when `ownership` is `'shared'`. The guard only sees access through the signal.
- **Values obtained around the Proxy**: through `unguard()`, `Object.getOwnPropertyDescriptor(state(), 'a').value`, or a closure inside the object.
- **Changes inside unsupported objects**: class instances, Date, typed arrays, DOM nodes and others. Map and Set need `collectionGuard`.
- **Changes inside Map keys and Set members.**
- **Children of frozen objects** and of read-only, non-configurable properties. If a guarded object is frozen later, its children are returned unguarded from then on, as different references.
- **Anything below `maxDepth`** (default 20), recorded once as NSG013. An object that is also reached on a shorter path is guarded.
- **Signals that are not guarded**, and everything in Angular's reactive graph: effect loops, unnecessary renders, unused signals.

No tool based on Proxy can promise complete detection.

## Not certain

- NSG008 for a nested object has confidence `unknown`. A moved object can look detached.
- NSG005 without an observed mutation may be harmless.
- NSG009 counts write attempts. High numbers can be intended.
- If one object is reachable on several paths, only the most recent one is shown. An object that moved within the state can briefly show its old path.

## Different from a native signal in development

- References differ from the originals. See [object identity](object-identity.md).
- `structuredClone`, `postMessage` and IndexedDB reject proxies. Use `snapshot()`.
- After `update((c) => ({ ...c }))` the new object contains guarded nested values. If you keep that object yourself, changes to its nested values are reported too.
- `console.log(state())` shows a `Proxy`. `console.log(snapshot(state()))` is easier to read.
- `state().push === Array.prototype.push` is `false`.
- Reads of large lists are slower. See [performance](performance.md).

## Deferred

- Attribution of a mutation to a read-only view (not possible with a shared value)
- Detection of earlier changes through the original reference (needs snapshots)
- A complete search whether an object still belongs to the state (cost)
- Adapters for custom classes and collection subclasses
- A build option that removes the guard code from production bundles. Angular has no documented compile-time flag for this
- Bundle size: the core is 5.8 KB gzipped, above its 4 KB design target

## Not planned

Stores, drafts, time travel, automatic repair, telemetry, browser extensions, and anything that needs private Angular APIs.
