import { untracked } from '@angular/core';
import { SignalMutationError } from './error';
import { formatDiagnostic } from './format';
import {
  DIAGNOSTIC_SCHEMA_VERSION,
  type Hub,
  type SignalGuardCode,
  type SignalGuardConfidence,
  type SignalGuardDiagnostic,
  type SignalGuardSettings,
  type SignalGuardSeverity,
} from './models';
import { clean, ENTRY, formatPath, immutableFix, isIgnored, maskKey } from './path';
import { GUARDS, isObject, isSupported, own, unguard, type Guarded } from './plain';

/** Creates a proxy for a Map or Set, or returns `undefined` for other objects. See `collectionGuard`. */
export type CollectionGuard = (target: object, node: GuardNode) => object | undefined;

export interface EngineConfig extends SignalGuardSettings {
  name?: string | undefined;
  console?: boolean;
  /** The signal has no setter of its own (`guardedReadonly`). */
  readonly?: boolean;
}

/** Example replacements for mutating array methods; `%` is the array. */
const MUTATORS: Record<string, string> = {
  push: '[...%, newItem]',
  pop: '%.slice(0, -1)',
  shift: '%.slice(1)',
  unshift: '[newItem, ...%]',
  splice: '[...%.slice(0, start), ...newItems, ...%.slice(start + deleteCount)]',
  sort: '[...%].sort(compare)',
  reverse: '[...%].reverse()',
  fill: '[...%].fill(value)',
  copyWithin: '[...%].copyWithin(target, start)',
};

const TITLES: Record<SignalGuardCode, string> = {
  NSG001: 'Direct mutation detected',
  NSG002: 'Nested mutation detected',
  NSG003: 'Array mutation detected',
  NSG004: 'Collection mutation detected',
  NSG005: 'Same-reference update',
  NSG006: 'Mutable update callback',
  NSG007: 'Equality suppressed update',
  NSG008: 'Possible stale-reference mutation',
  NSG009: 'High-frequency updates',
  NSG010: 'Reentrant signal update',
  NSG011: 'Unsupported object type',
  NSG012: 'Mutation blocked',
  NSG013: 'Guard depth limit reached',
  NSG014: 'Value already guarded by another signal',
  NSG015: 'Diagnostic capacity exceeded',
};

type Mutation = { keys: PropertyKey[]; op: string; fix?: string; stack?: string | undefined };
type AnyFn = (this: unknown, ...args: unknown[]) => unknown;

let ids = 0;

export function createDiagnostic(
  d: Pick<SignalGuardDiagnostic, 'code' | 'severity' | 'confidence' | 'signalId' | 'message'> & { [K in keyof SignalGuardDiagnostic]?: SignalGuardDiagnostic[K] | undefined },
): SignalGuardDiagnostic {
  const all = { schemaVersion: DIAGNOSTIC_SCHEMA_VERSION, title: TITLES[d.code], timestamp: Date.now(), ...d, suggestions: Object.freeze([...(d.suggestions ?? [])]) };
  return Object.freeze(Object.fromEntries(Object.entries(all).filter((e) => e[1] !== undefined))) as unknown as SignalGuardDiagnostic;
}

/**
 * Proxy handler of one guarded object. It knows where the object was last
 * reached (parent and key), but never references the object itself, so old
 * states stay collectable.
 */
export class GuardNode implements ProxyHandler<object> {
  parent: GuardNode | null = null;
  key: PropertyKey = '';
  depth = 0;
  /** The engine epoch in which the object was last reached from the root; -1 = never. */
  epoch = -1;

  constructor(readonly engine: GuardEngine) {}

  path(last?: PropertyKey): PropertyKey[] {
    const keys = last === undefined ? [] : [last];
    return this.parent ? [...this.parent.path(this.key), ...keys] : keys;
  }

  get(t: object, k: PropertyKey, r: unknown): unknown {
    const v: unknown = Reflect.get(t, k, r);
    if (typeof v === 'function') return Array.isArray(t) && typeof k === 'string' ? arrayMethod(k, v as AnyFn) : v;
    if (!isObject(v)) return v;
    const g = this.engine.wrap(v, this, k);
    if (g === v) return v;
    // Proxy invariant: a read-only, non-configurable property must return its exact value.
    const d = Reflect.getOwnPropertyDescriptor(t, k);
    return d && !d.configurable && !d.writable && 'value' in d ? v : g;
  }

  set(t: object, k: PropertyKey, v: unknown, r: unknown): boolean {
    const d = Reflect.getOwnPropertyDescriptor(t, k);
    // Setters run with the proxy as `this`, so what they change is seen there. Writes to
    // an object that merely inherits from this one do not change it.
    if (unguard(r) !== t || r === t || (d ? !('value' in d) : k === '__proto__' && k in t)) return Reflect.set(t, k, v, r);
    // `state().x = state().x` changes nothing.
    if (!this.engine.blocking && d && Object.is(unguard(d.value), unguard(v))) return Reflect.set(t, k, v);
    return this.change(t, k, 'Assignment', k === 'length' ? '%.slice(0, newLength)' : undefined, () => Reflect.set(t, k, v));
  }

  deleteProperty(t: object, k: PropertyKey): boolean {
    if (!Object.hasOwn(t, k)) return true;
    const key = maskKey(k);
    return this.change(t, k, 'Deletion', Array.isArray(t) ? `%.filter((_, i) => i !== ${key})` : `(({ ${key}, ...rest }) => rest)(%)`, () => Reflect.deleteProperty(t, k));
  }

  defineProperty(t: object, k: PropertyKey, d: PropertyDescriptor): boolean {
    const run = () => Reflect.defineProperty(t, k, d);
    // Object.freeze() and Object.seal() only change attributes, not the state.
    return 'value' in d || 'get' in d || 'set' in d || !Object.hasOwn(t, k) ? this.change(t, k, 'Property definition', undefined, run) : run();
  }

  setPrototypeOf(t: object, proto: object | null): boolean {
    const run = () => Reflect.setPrototypeOf(t, proto);
    return proto === Object.getPrototypeOf(t) ? run() : this.change(t, undefined, 'Prototype change', '%', run);
  }

  private change(t: object, k: PropertyKey | undefined, op: string, fix: string | undefined, run: () => boolean): boolean {
    return this.engine.mutate(this, t, k, op, Array.isArray(t) ? 'NSG003' : this.parent ? 'NSG002' : 'NSG001', fix, run, true);
  }
}

const methods = /* @__PURE__ */ new Map<string, AnyFn>();

/** Array methods that need care on a guarded array; every other function is returned as it is. */
function arrayMethod(name: string, native: AnyFn): AnyFn {
  const fix = Object.hasOwn(MUTATORS, name) ? MUTATORS[name] : undefined;
  // Search methods must find an item by its original or its guarded reference.
  const search = /^(includes|indexOf|lastIndexOf)$/.test(name);
  if ((!fix && !search) || native !== (Array.prototype as unknown as Record<string, unknown>)[name]) return native;
  let fn = methods.get(name);
  if (!fn) {
    fn = function (...args) {
      const g = isObject(this) ? (GUARDS.get(this) as Guarded<GuardNode> | undefined) : undefined;
      if (!g || !Array.isArray(g.t)) return native.apply(this, args);
      const t = g.t as unknown[];
      if (search) return native.apply(t.map(unguard), [unguard(args[0]), ...args.slice(1)]);
      const e = g.h.engine;
      // Elements handed to application code keep the identity that reads return.
      const out = (v: unknown) => (isObject(v) ? e.wrap(v, null, '') : v);
      return e.mutate(g.h, t, undefined, `${name}()`, 'NSG003', fix, () => {
        const compare = args[0];
        if (name === 'sort' && typeof compare === 'function') args[0] = (a: unknown, b: unknown) => (compare as AnyFn)(out(a), out(b));
        const result = native.apply(t, args);
        return result === t ? g.p : name === 'splice' ? (result as unknown[]).map(out) : out(result);
      });
    };
    methods.set(name, fn);
  }
  return fn;
}

/** Everything that belongs to one guarded signal. */
export class GuardEngine {
  readonly id = `sg-${++ids}`;
  readonly blocking: boolean;
  private readonly name: string | undefined;
  private readonly maxDepth: number;
  private readonly cache = new WeakMap<object, Guarded<GuardNode>>();
  private readonly seen = new Map<string, number>();
  private readonly types = new WeakSet<object>();
  /** The value the signal currently holds. */
  private current: unknown;
  private epoch = 0;
  /** A mutation was observed since the signal last received a new value. */
  private dirty = false;
  /** Set while an update callback runs. */
  private frame: { first?: Mutation } | undefined;
  private busy = false;
  private depthReported = false;
  private times: number[] = [];
  private attempts = 0;
  private accepted = 0;
  /** The result of the custom equality function during the current write. */
  equalResult: boolean | undefined;

  constructor(
    readonly config: EngineConfig,
    private readonly hub: Hub | null,
    private readonly customEqual: boolean,
  ) {
    this.blocking = config.mode === 'throw';
    this.name = config.name === undefined ? undefined : clean(config.name);
    this.maxDepth = config.deep === false ? 0 : config.maxDepth!;
    hub?.register(this.name ?? '(unnamed)', config.mode!);
  }

  // ---- Values -------------------------------------------------------------

  /** Prepares a value for storage in the signal. */
  root(value: unknown): unknown {
    if (!isObject(value)) return value;
    const { mode, ownership } = this.config;
    if (mode === 'freeze') {
      if (!isSupported(unguard(value))) this.unsupported(value, []);
      return own(value, ownership !== 'shared', true);
    }
    return this.wrap(ownership === 'clone' ? (own(value, true, false, (v) => this.owns(v)) as object) : value, null, '');
  }

  /** Records the value the signal now holds. */
  adopt(value: unknown): void {
    if (Object.is(value, this.current)) return;
    this.current = value;
    this.dirty = false;
    this.epoch++;
    if (isObject(value) && this.owns(value)) Object.assign((GUARDS.get(value) as Guarded<GuardNode>).h, { parent: null, depth: 0, epoch: this.epoch });
  }

  private owns(v: object): boolean {
    return (GUARDS.get(v) as Guarded<GuardNode> | undefined)?.h.engine === this;
  }

  /** The guarded version of an object, or the object itself when it cannot be guarded. */
  wrap(value: object, parent: GuardNode | null, key: PropertyKey): object {
    let g = GUARDS.get(value) as Guarded<GuardNode> | undefined;
    if (g && g.h.engine !== this) {
      // Keep another signal's proxy, so `selected() === items()[0]` stays true, unless
      // that would weaken this signal's protection.
      const other = g.h.engine;
      if (!this.blocking || other.blocking) return value;
      if (!parent)
        this.emit('NSG014', 'info', 'confirmed', `The value is also guarded by ${other.name ?? other.id}, which does not block mutations. This signal uses its own guard, so the two signals return different references for the same object.`);
      value = g.t;
      g = undefined;
    }
    g ??= this.cache.get(value);
    if (!g) {
      const node = new GuardNode(this);
      let proxy: object | undefined;
      if (isSupported(value)) {
        if (parent && parent.depth >= this.maxDepth) {
          if (!this.depthReported && this.config.deep !== false) {
            this.depthReported = true;
            this.emit('NSG013', 'info', 'confirmed', `Objects nested deeper than ${this.maxDepth} levels are not guarded. Raise maxDepth if they should be.`, { keys: parent.path(key), op: 'Read' });
          }
          return value;
        }
        proxy = new Proxy(value, node);
      } else {
        proxy = this.config.collections?.(value, node);
        if (!proxy) {
          this.unsupported(value, parent?.path(key) ?? []);
          return value;
        }
      }
      g = { p: proxy, t: value, h: node };
      this.cache.set(value, g);
      GUARDS.set(proxy, g);
    }
    const node = g.h;
    // Remember the most recent way to reach the object. Epochs never decrease and depths
    // strictly decrease towards the root, so parent links cannot form a cycle.
    if (parent && (parent.epoch > node.epoch || (parent.epoch === node.epoch && parent.depth < node.depth))) {
      node.parent = parent;
      node.key = key;
      node.depth = parent.depth + 1;
      node.epoch = parent.epoch;
    }
    return g.p;
  }

  private unsupported(value: object, keys: PropertyKey[]): void {
    const proto = (Object.getPrototypeOf(value) ?? value) as object;
    if (this.types.has(proto)) return;
    this.types.add(proto);
    const ctor: unknown = Reflect.getOwnPropertyDescriptor(proto, 'constructor')?.value;
    const type = typeof ctor === 'function' ? clean(ctor.name) : 'object';
    const collection = this.config.mode !== 'freeze' && (value instanceof Map || value instanceof Set);
    this.emit('NSG011', 'info', 'confirmed', `${type} values are stored as they are; mutations inside them are not detected.${collection ? ' Pass collections: collectionGuard to guard Map and Set.' : ''}`, { keys, op: 'Read' });
  }

  // ---- Mutations ----------------------------------------------------------

  /** Runs, reports or blocks one logical mutation. */
  mutate<R>(node: GuardNode, target: object, key: PropertyKey | undefined, op: string, code: SignalGuardCode, fix: string | undefined, run: () => R, reflect = false): R {
    const keys = node.path(key);
    if (isIgnored(keys, this.config.ignorePaths)) return run();
    const stale = this.staleness(node, target);
    if (stale) code = 'NSG008';
    if (this.blocking) {
      this.hub?.mutation(code, true);
      const error = new SignalMutationError(this.name, formatPath(keys, this.config.privacy), clean(op), code);
      this.emit('NSG012', 'error', 'confirmed', 'A direct mutation was rejected. The state was not changed.', { keys, op, fix: fix ?? '', stack: this.stack() }, code);
      throw error;
    }
    const result = run();
    // The engine itself refused (for example a frozen object): nothing changed, JavaScript throws its TypeError.
    if (reflect && !result) return result;
    this.hub?.mutation(code, false);
    const m: Mutation = { keys, op, stack: this.stack(), ...(fix === undefined ? {} : { fix }) };
    if (stale) {
      this.emit(code, 'warning', stale, "The changed object may no longer be part of the signal's current state. Do not keep references to old values; read the signal again.", { ...m, fix: '' });
    } else {
      this.dirty = true;
      if (this.frame) this.frame.first ??= m;
      else this.emit(code, 'warning', 'confirmed', 'The value was changed without the signal setter. Computed signals, effects and templates may not be notified.', m);
    }
    return result;
  }

  /** Whether the object has left the current state; undefined when it has not. */
  private staleness(node: GuardNode, target: object): SignalGuardConfidence | undefined {
    if (node.epoch === this.epoch) return undefined;
    if (!node.parent) return 'inferred';
    // Shared structure: the object may still be at its last known place.
    let v = unguard(this.current);
    for (const k of node.path()) {
      if (k === ENTRY) return undefined;
      if (!isObject(v)) return 'unknown';
      v = unguard(Reflect.getOwnPropertyDescriptor(v, k)?.value);
    }
    return v === target ? undefined : 'unknown';
  }

  private stack(): string | undefined {
    if (!this.config.captureStack) return undefined;
    // Without this method's own frames and without URL query strings.
    return new Error('Mutation').stack?.replace(/\?[^\s:)]*/g, '');
  }

  // ---- Writes -------------------------------------------------------------

  set(value: unknown, nativeSet: (value: unknown) => void): void {
    this.attempt();
    const next = this.root(value);
    this.equalResult = undefined;
    nativeSet(next);
    this.settle(next);
  }

  update(updater: (value: unknown) => unknown, nativeUpdate: (updater: (value: unknown) => unknown) => void): void {
    this.attempt();
    const frame: { first?: Mutation } = {};
    let next: unknown;
    nativeUpdate((current) => {
      const outer = this.frame;
      this.frame = frame;
      let returned = false;
      try {
        next = updater(current);
        returned = true;
      } finally {
        this.frame = outer;
        if (!returned && frame.first) this.emit('NSG006', 'warning', 'confirmed', 'The update callback changed the existing state and then threw. The change remains, but no update was made.', frame.first);
      }
      next = this.root(next);
      this.equalResult = undefined;
      return next;
    });
    this.settle(next, frame);
  }

  private settle(next: unknown, frame?: { first?: Mutation }): void {
    const same = Object.is(next, this.current);
    const notified = this.customEqual ? this.equalResult === false : !same;
    if (frame?.first) {
      this.emit(
        'NSG006',
        same && notified ? 'info' : 'warning',
        'confirmed',
        same
          ? `The update callback changed the existing state and returned the same reference. ${notified ? 'The custom equality function still let the update through, but computed signals may compare references.' : 'Reactive consumers were not notified.'}`
          : 'The update callback changed the existing state before returning a new reference. Code that holds the previous value sees the change too.',
        frame.first,
      );
    } else if (same && !notified && isObject(next) && (this.dirty || !frame)) {
      this.emit(
        'NSG005',
        this.dirty ? 'warning' : 'info',
        this.dirty ? 'confirmed' : 'unknown',
        this.dirty
          ? 'The value was mutated and then set again with the same reference. Equality treats it as unchanged, so reactive consumers were not notified.'
          : 'The new value is the object the signal already holds, so nothing was notified. This is fine if nothing changed.',
        { keys: [], op: frame ? 'update()' : 'set()', fix: '{ ...%, changedProperty: newValue }' },
      );
    } else if (!same && !notified && isObject(next)) {
      this.emit('NSG007', 'info', 'confirmed', 'A new object was supplied, but the custom equality function considered it equal, so the signal kept its old value. Check that this is intentional.');
    }
    if (notified) {
      this.accepted++;
      this.adopt(next);
    }
  }

  /** Bookkeeping before every write: reentrancy and update frequency. */
  private attempt(): void {
    if (this.frame) this.emit('NSG010', 'warning', 'confirmed', 'An update callback wrote to its own signal. The value returned by the outer callback replaces that write.');
    const f = this.config.updateFrequency;
    if (!f?.enabled) return;
    const limit = positive(f.threshold, 100, 10_000);
    const windowMs = positive(f.windowMs, 1000);
    const now = Date.now();
    this.attempts++;
    // A ring of the last `limit` write times: the slot being replaced is the write `limit` writes ago.
    const slot = (this.attempts - 1) % limit;
    const oldest = this.times[slot];
    this.times[slot] = now;
    if (oldest !== undefined && now - oldest <= windowMs) {
      this.emit(
        'NSG009',
        'warning',
        'inferred',
        `More than ${limit} write attempts within ${windowMs} ms (${this.attempts} attempts and ${this.accepted} accepted changes on this signal so far). This may be intentional; otherwise look for repeated effects, event handlers, timers or unnecessary writes.`,
      );
    }
  }

  // ---- Diagnostics --------------------------------------------------------

  private emit(code: SignalGuardCode, severity: SignalGuardSeverity, confidence: SignalGuardConfidence, message: string, m?: Mutation, relatedCode?: SignalGuardCode): void {
    const { rules, privacy, dedupeMs, onDiagnostic, console: print, readonly } = this.config;
    const rule = rules?.[code];
    if (rule === 'off' || this.busy || this.hub?.active === false) return;
    const path = m && formatPath(m.keys, privacy);
    const operation = m && clean(m.op);

    const key = `${code}${relatedCode}${operation}${path?.replace(/\[\d+\]/g, '[]')}`;
    const now = Date.now();
    if (now - (this.seen.get(key) ?? -Infinity) < dedupeMs!) {
      this.hub?.repeat(code, this.name ?? '(unnamed)');
      return;
    }
    if (this.seen.size > 99) this.seen.clear();
    this.seen.set(key, now);

    const suggestions: string[] = [];
    const names = m?.keys.map((k) => maskKey(k, privacy)) ?? [];
    if (readonly) suggestions.push('Change the state where it is owned, with a new object, instead of changing the value this signal returns.');
    else if (m && m.fix !== '' && names.every((n) => /^[\w$]+$/.test(n)) && !privacy?.sanitizePath) {
      // For a property change the last key is part of the example, not of the path to it.
      const last = m.op.endsWith(')') ? undefined : names.pop();
      const isArrayIndex = last !== undefined && /^\d/.test(last);
      const leaf = m.fix ?? (last === undefined ? '%' : isArrayIndex ? `%.map((item, i) => (i === ${last} ? newItem : item))` : `({ ...%, ${last}: newValue })`);
      const variable = this.name && /^[a-z_$][\w$]*$/.test(this.name) ? this.name : 'signal';
      suggestions.push(`${variable}.update((current) => ${immutableFix(names, leaf).replace(/^{.*}$/s, '($&)')});`);
    }

    const d = createDiagnostic({ code, severity: rule ?? severity, confidence, signalId: this.id, signalName: this.name, operation, path, relatedCode, message, suggestions, stack: m?.stack });
    // Reporting must not track signals, change the result of the operation, or report on itself.
    this.busy = true;
    untracked(() => {
      try {
        onDiagnostic?.(d);
      } catch (e) {
        console.error('[SignalGuard] onDiagnostic failed:', e);
      }
      if (this.hub) this.hub.report(d, print !== false);
      else if (print !== false && d.severity !== 'info' && code !== 'NSG012') console[d.severity === 'error' ? 'error' : 'warn'](formatDiagnostic(d));
    });
    this.busy = false;
  }
}

/** A usable positive number, or the default. */
export const positive = (v: number | undefined, fallback: number, max = Infinity): number => (typeof v === 'number' && v >= 1 ? Math.min(Math.floor(v), max) : fallback);
