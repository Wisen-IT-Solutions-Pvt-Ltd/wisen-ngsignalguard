import type { SignalGuardPrivacyConfig } from './models';

/** Path segment for a value stored in a Map (its key is never shown). */
export const ENTRY = /* @__PURE__ */ Symbol('entry');

const SENSITIVE = /passw|token|secret|api_?key|authoriz|credential|session_?id/i;
// E-mail addresses, long numbers and long ids: probably data used as a key, not a property name.
const DYNAMIC = /@|\d{5}|^(?=.*\d)[\w-]{20,}$/;

/** Removes control characters and limits the length of text that ends up in a diagnostic. */
export const clean = (text: string, max = 60): string => {
  // eslint-disable-next-line no-control-regex
  const t = text.replace(/[\u0000-\u001f\u007f-\u009f\u2028\u2029]/g, ' ');
  return t.length > max ? t.slice(0, max) + '…' : t;
};

export const isIndex = (key: PropertyKey): boolean => /^\d+$/.test(String(key));

/** A printable, privacy-safe name for one key. */
export function maskKey(key: PropertyKey, privacy?: SignalGuardPrivacyConfig): string {
  if (key === ENTRY) return '<entry>';
  const k = String(key);
  if (isIndex(k)) return k.length > 9 ? '*' : k;
  const low = k.toLowerCase();
  if (SENSITIVE.test(k) || privacy?.redactKeys?.some((r) => low.includes(r.toLowerCase()))) return '<redacted>';
  return DYNAMIC.test(k) ? '*' : clean(k, 40);
}

const join = (keys: readonly string[]): string =>
  keys.reduce((path, k) => path + (isIndex(k) || k === '*' ? `[${k}]` : /^[\w$<>]+$/.test(k) ? `.${k}` : `[${JSON.stringify(k)}]`), '$');

/** `$.user.items[2].name`, sanitized. */
export function formatPath(keys: readonly PropertyKey[], privacy?: SignalGuardPrivacyConfig): string {
  const path = clean(join(keys.map((k) => maskKey(k, privacy))), 200);
  if (!privacy?.sanitizePath) return path;
  try {
    const custom: unknown = privacy.sanitizePath(path);
    if (typeof custom === 'string') return clean(custom, 200);
  } catch {
    // Fail closed.
  }
  return '[unavailable]';
}

/** True when the path, or a parent of it, is listed. `[*]` matches any index. */
export function isIgnored(keys: readonly PropertyKey[], ignore?: readonly string[]): boolean {
  if (!ignore?.length) return false;
  const path = join(keys.map(String));
  return ignore.some((rule) => [path, path.replace(/\[\d+\]/g, '[*]')].some((p) => p === rule || (p.startsWith(rule) && /[.[]/.test(p[rule.length]!))));
}

/**
 * Example code for an immutable version of a change. `%` in `leaf` stands for
 * the changed object: `['items']` and `[...%, newItem]` give
 * `({ ...current, items: [...current.items, newItem] })`.
 */
export function immutableFix(keys: readonly string[], leaf: string, at = 'current'): string {
  const [key, ...rest] = keys;
  if (key === undefined) return leaf.replaceAll('%', at);
  if (isIndex(key)) return `${at}.map((item, i) => (i === ${key} ? ${immutableFix(rest, leaf, 'item')} : item))`;
  return `({ ...${at}, ${key}: ${immutableFix(rest, leaf, `${at}.${key}`).replace(/^\(({.*})\)$/s, '$1')} })`;
}
