import { ReadError } from '../api/educationClient';

export type ReadState<T> = { status: 'loading' } | { status: 'ready'; data: T } | { status: 'error'; error: ReadError };

// Each mounted read owns its signal. Cleanup also suppresses late completions from an already resolved fetch.
export function startRead<T>(load: (signal: AbortSignal) => Promise<T>, publish: (state: ReadState<T>) => void) {
  const owner = new AbortController();
  publish({ status: 'loading' });
  void load(owner.signal).then(data => {
    if (!owner.signal.aborted) publish({ status: 'ready', data });
  }, error => {
    if (!owner.signal.aborted) publish({ status: 'error', error: error instanceof ReadError ? error : new ReadError('network') });
  });
  return () => owner.abort();
}
