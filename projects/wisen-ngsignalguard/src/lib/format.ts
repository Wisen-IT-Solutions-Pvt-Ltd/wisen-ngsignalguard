import type { SignalGuardDiagnostic } from './models';

/** The first line of a printed diagnostic. */
export const headline = (d: SignalGuardDiagnostic): string => `[SignalGuard] ${d.severity.toUpperCase()} ${d.code}: ${d.title}`;

/** Everything after the first line. */
export function details(d: SignalGuardDiagnostic): string {
  const facts = [`Signal: ${d.signalName ?? `(unnamed, ${d.signalId})`}`];
  if (d.path) facts.push(`Path: ${d.path}`);
  if (d.operation) facts.push(`Operation: ${d.operation}`);
  if (d.confidence !== 'confirmed') facts.push(`Confidence: ${d.confidence}`);
  return [facts.join('\n'), d.message, d.suggestions.length && `Suggested alternative:\n\n${d.suggestions.join('\n\n')}`, d.stack].filter(Boolean).join('\n\n');
}

/** Formats a diagnostic as plain text, as printed in the console. */
export const formatDiagnostic = (d: SignalGuardDiagnostic): string => `${headline(d)}\n\n${details(d)}`;
