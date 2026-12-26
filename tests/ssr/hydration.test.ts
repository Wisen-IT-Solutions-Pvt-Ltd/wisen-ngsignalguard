import { type ApplicationRef } from '@angular/core';
import { bootstrapApplication } from '@angular/platform-browser';
import { execFileSync } from 'node:child_process';
import { existsSync } from 'node:fs';
import { describe, expect, it, vi } from 'vitest';
import { SignalGuardService } from 'wisen-ngsignalguard';
import { App, appConfig } from './app';

describe('hydration', () => {
  it('reuses the server DOM, without mismatches, and stays reactive', async () => {
    // In the workspace the package is an alias for the source; elsewhere it is installed.
    const source = 'projects/wisen-ngsignalguard/src/public-api.ts';
    const alias = existsSync('node_modules/wisen-ngsignalguard') ? [] : [source];
    const html = execFileSync(process.execPath, ['tests/ssr/render.mjs', ...alias], { encoding: 'utf8' });
    expect(html).toContain('ngh=');
    document.documentElement.innerHTML = html.replace(/^[\s\S]*?<html[^>]*>|<\/html>[\s\S]*$/g, '');
    const h1 = document.querySelector('h1')!;
    const li = document.querySelector('li')!;
    const errors = [vi.spyOn(console, 'error'), vi.spyOn(console, 'warn')];

    const app: ApplicationRef = await bootstrapApplication(App, appConfig({ name: 'erin', delay: 0 }));
    await app.whenStable();
    expect(document.querySelector('h1')).toBe(h1);
    expect(document.querySelector('li')).toBe(li);
    expect(h1.textContent).toBe('erin');
    for (const e of errors) expect(e).not.toHaveBeenCalled();
    expect(app.injector.get(SignalGuardService).diagnostics().map((d) => d.code)).toEqual(['NSG001']);

    document.querySelector('button')!.click();
    await app.whenStable();
    expect(h1.textContent).toBe('renamed');
    app.destroy();
  }, 30_000);
});
