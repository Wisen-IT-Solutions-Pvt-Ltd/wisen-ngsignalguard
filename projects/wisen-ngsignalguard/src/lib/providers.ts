import { makeEnvironmentProviders, type EnvironmentProviders } from '@angular/core';
import { HUB, production } from './guarded-signal';
import { CONFIG, REPORTERS, SignalGuardService, type SignalGuardConfig, type SignalGuardReporter } from './service';

/**
 * Application-wide (or route-wide) defaults, diagnostic history and reporters
 * for guarded signals created in an injection context below this injector.
 */
export function provideSignalGuard(config: SignalGuardConfig = {}): EnvironmentProviders {
  if (config.productionEnabled) production.possible = true;
  return makeEnvironmentProviders([{ provide: CONFIG, useValue: config }, SignalGuardService, { provide: HUB, useExisting: SignalGuardService }]);
}

/** Adds a reporter. Pass a function to create it with `inject()`. Can be used several times. */
export function provideSignalGuardReporter(reporter: SignalGuardReporter | (() => SignalGuardReporter)): EnvironmentProviders {
  return makeEnvironmentProviders([{ provide: REPORTERS, multi: true, useFactory: typeof reporter === 'function' ? reporter : () => reporter }]);
}
