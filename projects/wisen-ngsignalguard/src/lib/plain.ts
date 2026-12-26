/** One guarded object: its proxy, the original and the proxy handler. */
export interface Guarded<H = unknown> {
  p: object;
  t: object;
  h: H;
}

// Weak identity maps. They keep nothing alive and cannot be enumerated.
export const GUARDS = /* @__PURE__ */ new WeakMap<object, Guarded>();
const FROZEN = /* @__PURE__ */ new WeakSet<object>();

export const isObject = (v: unknown): v is object => typeof v === 'object' && v !== null;

/**
 * Plain objects, null-prototype objects and ordinary arrays (from any realm).
 * Class instances, DOM nodes, Date, Map, promises, ... are not supported.
 */
export function isSupported(v: object): boolean {
  let proto = Object.getPrototypeOf(v) as object | null;
  if (Array.isArray(v) && proto) proto = Object.getPrototypeOf(proto) as object | null;
  return proto === null ? !Array.isArray(v) : Object.getPrototypeOf(proto) === null;
}

/**
 * Returns the original object behind a guarded value, or the value itself.
 * Use it to compare references: `unguard(a) === unguard(b)`. Shallow: nested
 * values of the result may still be guarded. Never mutate the result.
 */
export function unguard<T>(value: T): T {
  return isObject(value) ? ((GUARDS.get(value)?.t as T | undefined) ?? value) : value;
}

/**
 * Walks plain data without recursion and without invoking getters. Copies it
 * and/or freezes it; unsupported objects are kept by reference.
 */
export function own(root: unknown, copy: boolean, freeze: boolean, keep?: (v: object) => boolean): unknown {
  const done = new Map<object, object>();
  const queue: [object, object][] = [];
  const visit = (v: unknown): unknown => {
    if (!isObject(v) || keep?.(v)) return v;
    const raw = unguard(v);
    if (freeze && FROZEN.has(raw)) return raw;
    if (!isSupported(raw)) return v;
    let out = done.get(raw);
    if (!out) {
      out = !copy ? raw : Array.isArray(raw) ? new Array<unknown>(raw.length) : (Object.create(Object.getPrototypeOf(raw) as object | null) as object);
      done.set(raw, out);
      queue.push([raw, out]);
    }
    return out;
  };
  const result = visit(root);
  // The queue grows while it is being read.
  for (const [from, to] of queue) {
    for (const key of Reflect.ownKeys(from)) {
      const d = Reflect.getOwnPropertyDescriptor(from, key)!;
      const data = 'value' in d;
      if (data) d.value = visit(d.value);
      if (!copy || (key === 'length' && Array.isArray(from))) continue;
      if (data) d.writable = true;
      d.configurable = true;
      Object.defineProperty(to, key, d);
    }
  }
  if (freeze) for (const o of done.values()) FROZEN.add(Object.freeze(o));
  return result;
}

/**
 * A deep, mutable, unguarded copy of plain data. Use it for `structuredClone`,
 * `postMessage`, IndexedDB or a form draft, which cannot take a Proxy or should
 * not change signal state. Class instances, Map, Set and Date are kept by reference.
 */
export function snapshot<T>(value: T): T {
  return own(value, true, false) as T;
}
