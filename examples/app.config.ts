import { type ApplicationConfig, provideZonelessChangeDetection } from '@angular/core';
import { collectionGuard, provideSignalGuard, provideSignalGuardReporter } from 'wisen-ngsignalguard';

export const appConfig: ApplicationConfig = {
  providers: [
    provideZonelessChangeDetection(),
    provideSignalGuard({
      mode: 'warn',
      collections: collectionGuard,
      historyLimit: 100,
      rules: { NSG007: 'warning' },
      console: { collapsed: true, level: 'warning' },
    }),
    provideSignalGuardReporter({
      report(diagnostic) {
        if (diagnostic.severity === 'error') console.log(diagnostic.code, diagnostic.path);
      },
    }),
  ],
};
