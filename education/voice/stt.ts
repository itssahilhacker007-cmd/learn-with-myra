import type { Preview, Recognizer } from './types';
/** Explicit injection for fixtures only. The runtime has no default recognizer. */
export function syntheticRecognizer(result: Preview): Recognizer {
  return { simulated: true, async recognize(_audio, _language, signal) {
    signal.throwIfAborted(); return { ...result };
  } };
}
