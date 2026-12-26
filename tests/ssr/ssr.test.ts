// @vitest-environment node
import { provideEnvironmentInitializer, inject, PendingTasks } from '@angular/core';
import { bootstrapApplication, type BootstrapContext } from '@angular/platform-browser';
import { provideServerRendering, renderApplication } from '@angular/platform-server';
import { describe, expect, it } from 'vitest';
import { SignalGuardService, type SignalGuardDiagnostic } from 'wisen-ngsignalguard';
import { App, USER, appConfig } from './app';

function render(name: string, delay: number, services: SignalGuardService[]) {
  const config = appConfig({ name, delay });
  const wait = provideEnvironmentInitializer(() => {
    // Keeps the render open, so that two renders overlap.
    const done = inject(PendingTasks).add();
    setTimeout(done, inject(USER).delay);
    services.push(inject(SignalGuardService));
  });
  return renderApplication((context: BootstrapContext) => bootstrapApplication(App, { providers: [...config.providers, provideServerRendering(), wait] }, context), {
    document: '<html><head></head><body><app-root></app-root></body></html>',
    url: '/',
  });
}

describe('server-side rendering', () => {
  it('renders, isolates concurrent requests and keeps diagnostics out of the page', async () => {
    const seen = new Map<string, readonly SignalGuardDiagnostic[]>();
    const original = SignalGuardService.prototype.ngOnDestroy;
    // Read each application's history just before its injector is destroyed.
    SignalGuardService.prototype.ngOnDestroy = function (this: SignalGuardService) {
      seen.set(this.getRegisteredSignals()[0]!.name, this.diagnostics());
      original.call(this);
    };
    const services: SignalGuardService[] = [];
    const [a, b] = await Promise.all([render('alice', 60, services), render('bob', 10, services)]);
    SignalGuardService.prototype.ngOnDestroy = original;

    expect(a).toContain('<h1>alice</h1>');
    expect(b).toContain('<h1>bob</h1>');
    for (const html of [a, b]) {
      expect(html).toContain('<p>0</p>');
      expect(html).not.toMatch(/NSG0|schemaVersion|SignalGuard/);
    }
    expect(services[0]).not.toBe(services[1]);
    expect(seen.get('user-alice')!.map((d) => [d.code, d.signalName])).toEqual([['NSG001', 'user-alice']]);
    expect(seen.get('user-bob')!.map((d) => [d.code, d.signalName])).toEqual([['NSG001', 'user-bob']]);
    expect(services.every((s) => s.diagnostics().length === 0)).toBe(true);
    expect(Object.keys(globalThis).filter((k) => /guard|^sg/i.test(k))).toEqual([]);
  });
});
