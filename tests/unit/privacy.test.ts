import { describe, expect, it } from 'vitest';
import { formatDiagnostic, type GuardedSignalOptions } from 'wisen-ngsignalguard';
import { formatPath, immutableFix, isIgnored, maskKey } from '../../projects/wisen-ngsignalguard/src/lib/path';
import { guarded } from '../helpers';

describe('privacy', () => {
  const pathOf = (key: string, options: GuardedSignalOptions<Record<string, unknown>> = {}) => {
    const { state, seen } = guarded<Record<string, unknown>>({}, options);
    state()[key] = 'VALUE-7f3';
    expect(JSON.stringify(seen)).not.toContain('VALUE-7f3');
    return seen[0]!;
  };

  it.each([
    ['password', '$.<redacted>'],
    ['accessToken', '$.<redacted>'],
    ['api_key', '$.<redacted>'],
    ['john@example.com', '$[*]'],
    ['9876543210', '$[*]'],
    ['cus_4242424242', '$[*]'],
    ['3f2504e0-4f89-11d3-9a0c-0305e82c3301', '$[*]'],
    ['customerBillingAddressLines', '$.customerBillingAddressLines'],
    ['first name', '$["first name"]'],
    ['a\nb\u001b[31m', '$["a b [31m"]'],
  ])('path for key %j is %s', (key, path) => {
    const d = pathOf(key);
    expect(d.path).toBe(path);
    if (/[*<\s"]/.test(path)) expect(d.suggestions).toEqual([]);
  });

  it('supports extra keys and a custom sanitizer that fails closed', () => {
    expect(pathOf('aadhaarNo', { privacy: { redactKeys: ['AADHAAR'] } }).path).toBe('$.<redacted>');
    expect(pathOf('tenantX', { privacy: { sanitizePath: (p) => p.replace(/tenant\w+/, 'tenant') } })).toMatchObject({ path: '$.tenant', suggestions: [] });
    expect(pathOf('a', { privacy: { sanitizePath: () => { throw new Error(); } } }).path).toBe('[unavailable]');
    expect(pathOf('a', { privacy: { sanitizePath: () => 5 as never } }).path).toBe('[unavailable]');
  });

  it('limits lengths and cleans signal names', () => {
    expect(pathOf('k'.repeat(500)).path!.length).toBeLessThan(60);
    const { state, seen } = guarded({ n: 1 }, { name: 'a\r\nb' + 'x'.repeat(200) });
    state().n = 2;
    expect(seen[0]!.signalName).toMatch(/^a {2}bx+…$/);
    expect(seen[0]!.signalName!.length).toBe(61);
    expect(formatPath(Array.from({ length: 100 }, () => 'segment')).length).toBe(201);
  });

  it('never calls getters or toJSON, and never holds values', () => {
    let calls = 0;
    const value = { get secret() { calls++; return 1; }, toJSON() { calls++; return {}; }, n: 1, child: { n: 1 } };
    const { state, seen } = guarded(value, { ownership: 'clone' });
    state().n = 2;
    state().child.n = 2;
    state.update((c) => ((c.n = 3), c));
    JSON.stringify(seen);
    seen.map(formatDiagnostic);
    expect(calls).toBe(0);
    for (const d of seen) for (const v of Object.values(d)) expect(['string', 'number', 'object']).toContain(typeof v);
    expect(seen.every((d) => d.suggestions.every((s) => typeof s === 'string'))).toBe(true);
  });

  it('strips query strings from stacks', () => {
    const { state, seen } = guarded({ n: 1 }, { captureStack: true });
    state().n = 2;
    expect(seen[0]!.stack).not.toMatch(/\?/);
    expect(formatDiagnostic(seen[0]!)).toContain('Mutation');
  });

  it('formats unnamed signals and confidence', () => {
    const { state, seen } = guarded({ n: 1 });
    state.set(state());
    expect(formatDiagnostic(seen[0]!)).toMatch(/Signal: \(unnamed, sg-\d+\)\nPath: \$\nOperation: set\(\)\nConfidence: unknown/);
  });
});

describe('path helpers', () => {
  it('masks huge indexes and matches ignored paths at segment borders', () => {
    expect(maskKey('12')).toBe('12');
    expect(isIgnored(['a', 'b'], ['$.a'])).toBe(true);
    expect(isIgnored(['ab'], ['$.a'])).toBe(false);
    expect(isIgnored(['a', '3', 'x'], ['$.a[*]'])).toBe(true);
    expect(isIgnored(['a', '3'], ['$.a[3]'])).toBe(true);
    expect(isIgnored(['a'], undefined)).toBe(false);
  });

  it('builds nested immutable examples', () => {
    expect(immutableFix([], '[...%, x]')).toBe('[...current, x]');
    expect(immutableFix(['a', 'b'], '({ ...%, c: 1 })')).toBe('({ ...current, a: { ...current.a, b: { ...current.a.b, c: 1 } } })');
  });
});
