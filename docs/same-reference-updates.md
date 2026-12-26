# Same-reference updates and mutable callbacks

By default Angular compares old and new values with `Object.is`. If you set the object the signal already holds, nothing is notified, even if the object was changed in between.

## NSG005: same-reference update

| Situation | Severity | Confidence |
|---|---|---|
| A mutation was observed, then `set()` or `update()` with the same object | warning | confirmed |
| `set()` with the same object, no mutation observed | info | unknown |
| `update((c) => c)`, no mutation observed | not reported | |
| Equal primitives, such as `count.set(count())` | not reported | |

If your `equal` function returns `false` for the same object, the update does notify and is not reported.

## NSG006: mutable update callback

| Callback | Result |
|---|---|
| Mutates and returns the same object | Consumers were not notified |
| Mutates and returns a new object | Consumers are notified, but the previous value was changed too |
| Mutates and throws | The change stays without an update |
| Mutates a copy | Correct, nothing is reported |

Several mutations in one callback give one diagnostic, for the first of them. The callback is called once, and its errors reach you unchanged.

```typescript
cart.update((c) => {
  const items = [...c.items]; // a copy may be changed freely
  items.push(newItem);
  return { ...c, items };
});
```

The copy above is shallow. `items[0].qty = 2` would still change an object of the current state, and is reported.

## NSG010: reentrant update

```typescript
state.update((c) => {
  state.set(other); // replaced by the return value below
  return c;
});
```

Only writes to the same guarded signal inside its own callback are detected. Effect loops and cycles across signals are not.

The guard never clones a value to force a notification and never notifies by itself.
