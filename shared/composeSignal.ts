/** Combine a caller abort with a timeout, retaining which event caused it. */
export function composeSignal(context: { signal?: AbortSignal; timeoutMs?: number }) {
  const controller = new AbortController();
  let timedOutFlag = false;
  let callerCancelled = false;
  const onAbort = () => {
    callerCancelled = true;
    controller.abort();
  };
  if (context.signal?.aborted) onAbort();
  context.signal?.addEventListener('abort', onAbort, { once: true });
  const timer = context.timeoutMs
    ? setTimeout(() => {
        timedOutFlag = true;
        controller.abort();
      }, context.timeoutMs)
    : null;
  timer?.unref?.();
  return {
    signal: controller.signal,
    timedOut: () => timedOutFlag,
    cancelledByCaller: () => callerCancelled,
    cleanup: () => {
      if (timer) clearTimeout(timer);
      context.signal?.removeEventListener('abort', onAbort);
    },
  };
}
