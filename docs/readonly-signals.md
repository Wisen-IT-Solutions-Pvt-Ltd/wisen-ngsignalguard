# Read-only signals

`asReadonly()` removes `set` and `update`. It does not make the value immutable:

```typescript
const internal = signal({ name: 'John' });
const view = internal.asReadonly();
view().name = 'David'; // compiles and changes the state
```

With a guarded signal the read-only view returns the same guarded value, so this is reported or blocked with the settings of `internal`. The view is Angular's own.

The diagnostic does not say that the change came through the view: both signals return the same object, so this cannot be known.

## guardedReadonly

Use it for signals you did not create:

```typescript
readonly user = input.required<User>();
readonly safeUser = guardedReadonly(this.user, { name: 'user' });

readonly orders = guardedReadonly(inject(OrderStore).orders, { mode: 'throw' });
```

It is an Angular `computed()` over the source, so tracking is unchanged. Only changes made through the returned signal are seen. When the guard is off, the source signal itself is returned.

With `mode: 'freeze'` the view returns a frozen copy, which is made again whenever the source changes.
