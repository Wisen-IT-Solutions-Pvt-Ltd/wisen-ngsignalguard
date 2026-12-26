import { Component, InjectionToken, inject, provideZonelessChangeDetection, type ApplicationConfig } from '@angular/core';
import { provideClientHydration } from '@angular/platform-browser';
import { SignalGuardService, guardedSignal, immutableSignal, provideSignalGuard, type SignalGuardDiagnostic } from 'wisen-ngsignalguard';

export const USER = new InjectionToken<{ name: string; delay: number }>('USER');
export const SEEN = new InjectionToken<SignalGuardDiagnostic[]>('SEEN');

@Component({ selector: 'app-root', template: '<h1>{{ user().name }}</h1><ul>@for (r of rows(); track r) {<li>{{ r }}</li>}</ul><p>{{ count }}</p><button (click)="rename()">x</button>' })
export class App {
  private readonly guard = inject(SignalGuardService);
  private readonly request = inject(USER);
  readonly count = this.guard.diagnostics().length;
  readonly user = guardedSignal({ name: '', role: 'viewer' }, { name: `user-${this.request.name}` });
  readonly rows = immutableSignal(['a', 'b']);

  constructor() {
    this.user().role = 'admin';
    this.user.update((u) => ({ ...u, name: this.request.name }));
  }

  rename(): void {
    this.user.update((u) => ({ ...u, name: 'renamed' }));
  }
}

export const appConfig = (user: { name: string; delay: number }): ApplicationConfig => ({
  providers: [provideZonelessChangeDetection(), provideClientHydration(), { provide: USER, useValue: user }, provideSignalGuard({ console: false })],
});
