import type { CollectionGuard } from './engine';
import { ENTRY } from './path';
import { isObject } from './plain';

type AnyFn = (this: unknown, ...args: unknown[]) => unknown;

const FIXES: Record<string, string> = {
  'Set.add': 'new Set(%).add(value)',
  'Set.delete': 'new Set([...%].filter((v) => v !== value))',
  'Set.clear': 'new Set()',
  'Map.set': 'new Map(%).set(key, value)',
  'Map.delete': 'new Map([...%].filter(([k]) => k !== key))',
  'Map.clear': 'new Map()',
};

/**
 * Guards native `Map` and `Set` values. Pass it as `collections: collectionGuard`.
 *
 * Methods run on the original collection. Map values are guarded when read.
 * Map keys and Set members are returned as they are, because their identity
 * decides lookups; changes inside them are not detected. Subclasses are not guarded.
 */
export const collectionGuard: CollectionGuard = (target, node) => {
  const proto: unknown = Object.getPrototypeOf(target);
  const isMap = proto === Map.prototype;
  if (!isMap && proto !== Set.prototype) return undefined;
  const type = isMap ? 'Map' : 'Set';
  const collection = target as Map<unknown, unknown>;
  const guard = (v: unknown) => (isMap && isObject(v) ? node.engine.wrap(v, node, ENTRY) : v);
  const cached = new Map<PropertyKey, AnyFn>();

  const wrapMethod = (key: PropertyKey, native: AnyFn): AnyFn => {
    const name = `${type}.${String(key)}`;
    if (Object.hasOwn(FIXES, name)) {
      return (...args) => {
        const run = () => {
          const result = native.apply(target, args);
          return result === target ? proxy : result;
        };
        // Adding what is there, or removing what is not, changes nothing.
        const [k, v] = args;
        const change = key === 'clear' ? collection.size > 0 : key === 'delete' ? collection.has(k) : !collection.has(k) || (key === 'set' && !Object.is(collection.get(k), v));
        return change || node.engine.blocking ? node.engine.mutate(node, target, undefined, `${name}()`, 'NSG004', FIXES[name], run) : run();
      };
    }
    if (key === 'forEach') return (callback, thisArg) => collection.forEach((v, k) => (callback as AnyFn).call(thisArg, guard(v), k, proxy));
    if (isMap) {
      if (key === 'get') return (k) => guard(collection.get(k));
      if (key === 'values') return () => iterate(collection.values(), guard);
      if (key === 'entries' || key === Symbol.iterator) return () => iterate(collection.entries(), ([k, v]) => [k, guard(v)]);
    }
    return native.bind(target);
  };

  const proxy: object = new Proxy(target, {
    get(t, key) {
      // Native accessors such as `size` need the original as receiver.
      const v: unknown = Reflect.get(t, key, t);
      if (typeof v !== 'function' || key === 'constructor') return v;
      let fn = cached.get(key);
      if (!fn) cached.set(key, (fn = wrapMethod(key, v as AnyFn)));
      return fn;
    },
  });
  return proxy;
};

function* iterate<A, B>(source: Iterable<A>, map: (v: A) => B): Generator<B, undefined> {
  for (const v of source) yield map(v);
  return undefined;
}
