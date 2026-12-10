import type { PostMessageRequest, PostMessageResponse, StartSessionResponse } from '../../../shared/education/contracts.v1';
import { MessageError, remainingMessageRecovery, validMessageText, type EducationClient } from '../api/educationClient';

interface Exchange {
  session: StartSessionResponse;
  request: Readonly<PostMessageRequest>;
  started: number;
  wallStart: number;
}

export type ConversationState = { status: 'message'; exchange: Exchange } & (
  | { outcome: 'pending' | MessageError['kind'] }
  | { outcome: 'delivered'; response: PostMessageResponse }
);

export function conversationActions(session: StartSessionResponse, client: Pick<EducationClient, 'message'>,
  signal: AbortSignal, available: () => boolean, current: () => ConversationState | undefined,
  publish: (state: ConversationState) => void) {
  let timer: ReturnType<typeof setTimeout> | undefined;
  signal.addEventListener('abort', () => clearTimeout(timer), { once: true });
  async function dispatch(exchange: Exchange, retry: boolean) {
    clearTimeout(timer);
    const pending: ConversationState = { status: 'message', outcome: 'pending', exchange };
    publish(pending);
    if (signal.aborted || current() !== pending) return;
    if (retry && remainingMessageRecovery(exchange) <= 0) {
      publish({ status: 'message', outcome: 'expired', exchange });
      return;
    }
    try {
      const response = await client.message(session, exchange.request, signal, retry ? exchange : undefined);
      if (!signal.aborted && current()?.exchange === exchange) publish({ status: 'message', outcome: 'delivered', exchange, response });
    } catch (error) {
      if (signal.aborted || current()?.exchange !== exchange) return;
      let outcome: Exclude<ConversationState['outcome'], 'delivered'> = error instanceof MessageError ? error.kind : 'unconfirmed';
      if (retry && ['lost', 'local', 'rejected'].includes(outcome)) outcome = 'unconfirmed';
      if (outcome === 'lost') {
        const delay = remainingMessageRecovery(exchange);
        if (delay <= 0) outcome = 'expired';
        else timer = setTimeout(() => {
          if (current()?.exchange === exchange && current()?.outcome === 'lost') publish({ status: 'message', outcome: 'expired', exchange });
        }, delay);
      }
      publish({ status: 'message', outcome, exchange });
    }
  }
  return {
    async send(message: string) {
      if (signal.aborted || !available() || !validMessageText(message)) return;
      const request = Object.freeze({ message, clientRequestId: crypto.randomUUID() });
      await dispatch(Object.freeze({ session, request, started: performance.now(), wallStart: Date.now() }), false);
    },
    async retry() {
      const state = current();
      if (signal.aborted || state?.outcome !== 'lost') return;
      if (remainingMessageRecovery(state.exchange) <= 0) {
        publish({ status: 'message', outcome: 'expired', exchange: state.exchange });
        return;
      }
      await dispatch(state.exchange, true);
    },
  };
}
