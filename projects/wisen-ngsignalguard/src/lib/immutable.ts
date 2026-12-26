import { signal, type WritableSignal } from '@angular/core';
import { isObject, isSupported, own, unguard } from './plain';

type Leaf = string | number | boolean | bigint | symbol | null | undefined | Date | ((...args: never[]) => unknown);

/** Read-only at every level, for the TypeScript compiler. */
export type DeepReadonly<T> = T extends Leaf
  ? T
  : T extends ReadonlyMap<infer K, infer V>
    ? ReadonlyMap<K, DeepReadonly<V>>
    : T extends ReadonlySet<infer V>
      ? ReadonlySet<DeepReadonly<V>>
      : { readonly [K in keyof T]: DeepReadonly<T[K]> };

export interface ImmutableSignalOptions<T> {
  /** Passed to Angular as `debugName`. */
  name?: string;
  equal?: (previous: DeepReadonly<T>, current: DeepReadonly<T>) => boolean;
  /**
   * `'clone'` (default) freezes a copy and leaves your object alone.
   * `'shared'` freezes the object you pass in.
   */
  ownership?: 'clone' | 'shared';
}

/**
 * A signal whose plain objects and arrays are deeply frozen, in development
 * **and** production. Mutations fail with JavaScript's own `TypeError`.
 *
 * `Object.freeze` cannot protect Map, Set, Date or class instances; these are
 * kept by reference, unfrozen.
 */
export function immutableSignal<T>(initialValue: T, options: ImmutableSignalOptions<T> = {}): WritableSignal<DeepReadonly<T>> {
  type V = DeepReadonly<T>;
  const lock = (value: unknown) => own(value, options.ownership !== 'shared', true) as V;
  const s = signal<V>(lock(initialValue), { ...(options.equal && { equal: options.equal }), ...(options.name !== undefined && { debugName: options.name }) });
  const set = s.set.bind(s);
  const update = s.update.bind(s);
  s.set = (value) => set(lock(value));
  s.update = (updater) => update((current) => lock(updater(current)));
  return s;
}

/**
 * Shallow immutable patch: `patchSignal(user, { name: 'David' })` is
 * `user.update((u) => ({ ...u, name: 'David' }))`.
 *
 * Works with every writable signal that holds a plain object. Unpatched nested
 * references are kept, an explicit `undefined` is written, and `__proto__`,
 * `constructor` and `prototype` keys are ignored.
 */
export function patchSignal<T extends object>(target: WritableSignal<T>, patch: Partial<NoInfer<T>> | ((current: T) => Partial<NoInfer<T>>)): void {
  target.update((current) => {
    const changes = typeof patch === 'function' ? patch(current) : patch;
    if (!isObject(current) || Array.isArray(current) || !isSupported(unguard(current))) throw new TypeError('patchSignal() needs a signal that holds a plain object.');
    const next = Object.create(Object.getPrototypeOf(current) as object | null) as T;
    const copy = (from: object, all: boolean) => {
      for (const key of Reflect.ownKeys(from)) {
        if (!Object.prototype.propertyIsEnumerable.call(from, key)) continue;
        if (!all && (key === '__proto__' || key === 'constructor' || key === 'prototype')) continue;
        Object.defineProperty(next, key, { value: (from as Record<PropertyKey, unknown>)[key], writable: true, enumerable: true, configurable: true });
      }
    };
    copy(current, true);
    copy(changes, false);
    return next;
  });
}
