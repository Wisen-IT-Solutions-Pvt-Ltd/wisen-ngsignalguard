# Privacy

## What a diagnostic contains

Codes, fixed texts, the signal name, property names in the path, operation names such as `push()`, and a timestamp. The type name of an unsupported object appears in NSG011.

It never contains old or new values, objects, components or errors. Getters and `toJSON` are not called. Nothing is stored outside memory, sent, or added to hydration state.

## Property names

Names can be sensitive too, so they are sanitized before a diagnostic is created, and therefore before any callback, reporter, console output, history or export:

| Name | Shown as |
|---|---|
| Contains `passw`, `token`, `secret`, `apikey` or `api_key`, `authoriz`, `credential`, `sessionid` or `session_id` | `<redacted>` |
| Contains a word from `privacy.redactKeys` (any case) | `<redacted>` |
| Contains `@` or five digits in a row, or has 20 or more letters and digits like an id | `*` |
| Map key | `<entry>` |
| Longer than 40 characters | cut |

When a name in the path was replaced, no code example is given.

```typescript
provideSignalGuard({
  privacy: {
    redactKeys: ['aadhaar', 'pan'],
    sanitizePath: (path) => path.replace(/\.tenants\.\w+/, '.tenants.*'),
  },
});
```

`sanitizePath` receives the sanitized path. If it throws or does not return a string, the path becomes `[unavailable]`. With `sanitizePath` set, code examples are left out.

`SignalMutationError` uses the same sanitized path.

## Limits

- Detection is based on patterns. A key such as a person's name looks like any other property name.
- Signal names are cleaned of control characters and shortened, but not redacted. Do not put personal data in them.
- Stack traces contain file names and function names. They are off by default.
- Your own `onDiagnostic` and reporters decide what happens to a diagnostic.
