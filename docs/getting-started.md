# Getting started

## Install

```bash
npm install wisen-ngsignalguard
```

Angular 20, 21 or 22 is required. There is nothing to register: `guardedSignal()` works on its own.

## Replace one signal

```typescript
import { Component } from '@angular/core';
import { guardedSignal } from 'wisen-ngsignalguard';

@Component({ selector: 'app-cart', template: `{{ cart().items.length }}` })
export class CartComponent {
  readonly cart = guardedSignal({ items: [] as Item[] }, { name: 'cart' });

  add(item: Item) {
    this.cart().items.push(item); // reported in the console
  }
}
```

The console shows the signal, the path, the operation and an example of the immutable version:

```typescript
this.cart.update((current) => ({ ...current, items: [...current.items, item] }));
```

The variable in the example is the signal's `name` when that is a valid lower-case identifier, and `signal` otherwise.

## Configure the application (optional)

```typescript
import { collectionGuard, provideSignalGuard } from 'wisen-ngsignalguard';

export const appConfig: ApplicationConfig = {
  providers: [provideSignalGuard({ collections: collectionGuard })],
};
```

This adds a diagnostic history, statistics, console groups and defaults for all guarded signals below this injector. See [configuration](configuration.md).

## A path for existing applications

1. Use `guardedSignal` in `warn` mode for the state you suspect.
2. Fix what is reported. Mark intended mutable areas with `ignorePaths`.
3. Set `mode: 'throw'` in unit tests, so that new mutations fail the build.
4. Use `throw` in development too, or `immutableSignal` where the guarantee must hold in production.

## Next

[Guard modes](guard-modes.md) · [Mutation detection](mutation-detection.md) · [Object identity](object-identity.md) · [Limitations](limitations.md)
