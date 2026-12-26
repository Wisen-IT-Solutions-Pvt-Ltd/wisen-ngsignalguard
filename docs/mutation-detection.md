# Mutation detection

In `warn` and `throw` mode, reading a guarded signal returns a `Proxy` around the stored object. Nested objects and arrays are wrapped when they are first read, not in advance.

## Operations

| Operation | Example |
|---|---|
| Assignment | `s().user.name = 'x'` |
| Deletion | `delete s().user.name` |
| Property definition | `Object.defineProperty(s(), 'x', { value: 1 })` |
| Prototype change | `Object.setPrototypeOf(s(), other)` |
| Array methods | see [array mutations](array-mutations.md) |
| Map and Set methods | see [collection support](collection-support.md) |

Not reported, because nothing changes: assigning the value a property already has, deleting a missing property, and `Object.freeze()`, `Object.seal()` or `Object.preventExtensions()`. In `throw` mode every assignment is rejected, even one with an equal value.

If JavaScript itself refuses the change, for example on a frozen object, you get its normal `TypeError` and no diagnostic in `warn` mode.

## Getters and setters

They run with the guarded object as `this`. A setter that writes `this._name` is reported for `$._name`, the property that changed.

## Paths

`$` is the signal value. `$.items[2].name` is a nested property. A path shows how the object was reached most recently; an object that is referenced twice is reported with the reference you used.

## Supported objects

| Guarded | Stored as they are |
|---|---|
| Plain objects, also from another realm | Class instances, component and service instances |
| Objects without a prototype | Date, RegExp, Promise, WeakMap, WeakSet |
| Arrays | Array subclasses, typed arrays, ArrayBuffer |
| Map and Set, with `collectionGuard` | Map and Set subclasses, DOM nodes |

Objects on the right work normally: private fields and native methods are not affected. The first time a type is met, an informational NSG011 is recorded.

## Stale references

```typescript
const old = state();
state.set({ count: 10 });
old.count = 20; // NSG008
```

An old root value gives `inferred` confidence. For a nested object, the guard checks whether it is still at its last known place in the current state. If it is, for example through structural sharing, the change is reported normally. If not, the result is NSG008 with confidence `unknown`, because the object may have moved. There is no search through the whole state.
