# Configuration

## Precedence

1. Options passed to `guardedSignal()` or `guardedReadonly()`
2. `provideSignalGuard()` of the nearest injector
3. Library defaults

An option that is `undefined` counts as not set. `rules`, `privacy` and other objects are replaced as a whole, not merged.

## Shared options

| Option | Type | Default |
|---|---|---|
| `enabled` | `boolean` | `true` |
| `productionEnabled` | `boolean` | `false` |
| `mode` | `'warn' \| 'throw' \| 'freeze' \| 'off'` | `'warn'` |
| `deep` | `boolean` | `true` |
| `maxDepth` | `number` | `20` |
| `ownership` | `'shared' \| 'clone'` | `'shared'`; `'clone'` in freeze mode |
| `rules` | `Partial<Record<SignalGuardCode, 'info' \| 'warning' \| 'error' \| 'off'>>` | `{}` |
| `ignorePaths` | `string[]` | `[]` |
| `captureStack` | `boolean` | `false` |
| `dedupeMs` | `number` | `1000` |
| `updateFrequency` | `{ enabled, threshold, windowMs }` | `{ enabled: false, threshold: 100, windowMs: 1000 }` |
| `collections` | `collectionGuard` | not set |
| `privacy` | `{ redactKeys, sanitizePath }` | built-in list |
| `onDiagnostic` | `(diagnostic) => void` | not set |

## Options of one signal

`name`, `equal`, `console` (`false` keeps this signal quiet) and `injector`.

## Options of `provideSignalGuard()`

`historyLimit` (default 100, at most 10,000) and `console`:

```typescript
provideSignalGuard({
  console: {
    enabled: true,
    format: 'grouped',      // or 'plain'
    collapsed: true,
    level: 'warning',       // 'info' also prints informational findings
    codes: ['NSG003'],      // only these codes
    signals: ['cart', /^user/],
  },
})
```

`console: false` turns printing off; the history still fills.

## Rules instead of flags

There is one switch per diagnostic code instead of a separate option for each check:

```typescript
rules: {
  NSG005: 'off',      // same-reference updates
  NSG007: 'warning',  // print equality suppressions
}
```

A rule changes reporting only. Mutations are still blocked in `throw` mode when their code is `'off'`.

## Paths that are mutable on purpose

```typescript
ignorePaths: ['$.cache', '$.rows[*].ui']
```

A path covers everything below it. `[*]` matches any array index. Ignored paths may also be changed in `throw` mode. They have no effect in `freeze` mode.

## Invalid values

An unknown mode becomes `warn`. Negative or non-numeric limits use their defaults. The library does not throw for a wrong configuration.

## Injection contexts

`guardedSignal()` looks for `provideSignalGuard()` when it is created in an injection context: component, directive and service fields and constructors, provider factories, and `runInInjectionContext()`. In an event handler or a module-level constant there is none, and only local options and defaults apply. To use the configuration there:

```typescript
guardedSignal(value, { injector: this.injector });
inject(SignalGuardService).signal(value); // keep the service and call it later
```

`provideSignalGuard()` can also be used in route `providers`. It then applies to that route's injector and replaces the parent configuration completely, with its own history.
