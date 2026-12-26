// @vitest-environment node
import { readFileSync, readdirSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import * as api from 'wisen-ngsignalguard';

const src = 'projects/wisen-ngsignalguard/src/lib';

describe('package hygiene', () => {
  it('exports exactly the documented runtime API', () => {
    expect(Object.keys(api).sort()).toEqual(
      ['SignalGuardService', 'SignalMutationError', 'collectionGuard', 'formatDiagnostic', 'guardedReadonly', 'guardedSignal', 'immutableSignal', 'patchSignal', 'provideSignalGuard', 'provideSignalGuardReporter', 'snapshot', 'unguard'].sort(),
    );
  });

  it('depends only on tslib and @angular/core', () => {
    const pkg = JSON.parse(readFileSync('projects/wisen-ngsignalguard/package.json', 'utf8')) as { dependencies: object; peerDependencies: object; sideEffects: boolean };
    expect(Object.keys(pkg.dependencies)).toEqual(['tslib']);
    expect(Object.keys(pkg.peerDependencies)).toEqual(['@angular/core']);
    expect(pkg.sideEffects).toBe(false);
  });

  it.each(readdirSync(src))('%s uses public Angular APIs only; no timers, DOM, storage, network or patching', (file) => {
    // Code only: comments are stripped.
    const code = readFileSync(join(src, file), 'utf8').replace(/\/\*[\s\S]*?\*\/|^\s*\/\/.*$/gm, '');
    for (const m of code.matchAll(/from '(@[^']+)'/g)) expect(m[1]).toBe('@angular/core');
    expect(code).not.toMatch(/ɵ|ngDevMode|reactiveNode|\bSIGNAL\b/);
    expect(code).not.toMatch(/\bsetInterval\(|\bsetTimeout\(|requestAnimationFrame|queueMicrotask/);
    expect(code).not.toMatch(/\bwindow\.|\bdocument\.|localStorage|sessionStorage|indexedDB/);
    expect(code).not.toMatch(/\bfetch\(|XMLHttpRequest|sendBeacon|WebSocket|prototype\.\w+\s*=[^=]/);
  });
});
