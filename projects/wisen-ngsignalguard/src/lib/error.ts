import type { SignalGuardCode } from './models';

/** Thrown in `throw` mode. The state is unchanged when it is thrown. */
export class SignalMutationError extends Error {
  override readonly name = 'SignalMutationError';
  readonly code: SignalGuardCode = 'NSG012';

  constructor(
    readonly signalName: string | undefined,
    readonly path: string,
    readonly operation: string,
    /** The code the mutation would have had in `warn` mode. */
    readonly relatedCode: SignalGuardCode,
  ) {
    super(
      `Signal ${signalName ? `"${signalName}" ` : ''}cannot be mutated directly.\n\nPath: ${path}\nOperation: ${operation}\n\nUse signal.set() or signal.update() with a new value instead.`,
    );
  }
}
