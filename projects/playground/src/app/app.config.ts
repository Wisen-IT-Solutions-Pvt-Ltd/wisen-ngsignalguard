import { provideZonelessChangeDetection, type ApplicationConfig } from '@angular/core';
import { collectionGuard, provideSignalGuard } from 'wisen-ngsignalguard';

export const appConfig: ApplicationConfig = {
  providers: [
    provideZonelessChangeDetection(),
    // dedupeMs: 0 shows every click; the default of 1000 ms is better for real work.
    provideSignalGuard({ dedupeMs: 0, historyLimit: 50, collections: collectionGuard, updateFrequency: { enabled: true, threshold: 100, windowMs: 1000 } }),
  ],
};
