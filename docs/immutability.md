# Immutability

Four different things are often called "read-only":

| | Protects | When |
|---|---|---|
| TypeScript `readonly` | against code the compiler checks | compile time only |
| `asReadonly()` | the signal, not the object in it | always |
| `guardedSignal` with `throw` or `freeze` | the value | development, unless `productionEnabled` |
| `immutableSignal` | the value, plain objects and arrays | always |

## immutableSignal

```typescript
const user = immutableSignal({ name: 'John', preferences: { theme: 'dark' } });
user().preferences.theme = 'light'; // compile error and TypeError
user.update((c) => ({ ...c, preferences: { ...c.preferences, theme: 'light' } }));
```

- Type: `WritableSignal<DeepReadonly<T>>`. Functions and `Date` stay as they are; Map and Set become `ReadonlyMap` and `ReadonlySet`.
- The same behaviour, references and errors in development and production.
- The value is copied and the copy frozen. `ownership: 'shared'` freezes your object instead.
- New data costs time proportional to its size; unchanged parts are reused.
- Map, Set, Date and class instances are not frozen at runtime.
- It has no diagnostics. For update diagnostics use `guardedSignal` with `mode: 'freeze'`.

This protects against mistakes. It is not a security boundary against hostile code in the same page.

## patchSignal

`patchSignal(user, { name: 'David' })` equals `user.update((u) => ({ ...u, name: 'David' }))`.

- Shallow. A nested object in the patch replaces the old one.
- `{ note: undefined }` writes `undefined`; it does not skip or delete the property.
- It always creates a new object, so it notifies even if the values are the same.
- The patch may be a function of the current value.
- `__proto__`, `constructor` and `prototype` keys are ignored.
- The signal must hold a plain object. Arrays, class instances and `null` cause a `TypeError`.

## Larger updates

There is no draft system. If nested spreads become hard to read, use [Immer](https://immerjs.github.io/immer/) or a signal store; the guard then checks that nothing bypasses it.
