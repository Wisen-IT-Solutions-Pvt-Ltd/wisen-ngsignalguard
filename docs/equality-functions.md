# Custom equality

`equal` is passed to Angular. The guard records the result of the call Angular makes and never calls your function itself: one write, one call. Exceptions reach your code unchanged and the signal keeps its value.

## NSG007: equality suppressed an update

```typescript
const customer = guardedSignal({ id: 1, name: 'John' }, { name: 'customer', equal: (a, b) => a.id === b.id });
customer.set({ id: 1, name: 'David' });
customer().name; // 'John'
```

This is often what you want, so it is informational and not printed by default. `rules: { NSG007: 'warning' }` makes it visible. Primitive values are not reported.

## What your function receives

In `warn` and `throw` mode both arguments are guarded values, the same references that `state()` returns. Comparing properties, ids or nested references works as with a plain signal: `a.items === b.items` is true when `items` was carried over.

Comparing an argument with an original object from outside does not work in development. Use `unguard(a) === original`.

An equality function should not change its arguments. If it does, the mutation is reported like any other.

## `equal: () => false`

This makes every write notify, including writes of the same object. NSG005 is then not reported, and NSG006 becomes informational. Computed signals that return the same nested object still do not propagate, so immutable updates remain the safer choice.
