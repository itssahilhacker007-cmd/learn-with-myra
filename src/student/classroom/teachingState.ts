import type { Concept, RequestTeachingResponse, SessionId, TopicId } from '../../../shared/education/contracts.v1';
import { type EducationClient, TeachingError } from '../api/educationClient';
import type { SessionState } from './sessionState';

export type Established = Extract<SessionState, { status: 'established' }>;
interface Attempt {
  sessionId: SessionId;
  topicId: TopicId;
  concept: Concept;
}
export type TeachingState =
  | { status: 'idle' | 'unavailable' }
  | { status: 'pending' | TeachingError['kind']; attempt: Attempt }
  | { status: 'delivered'; attempt: Attempt; response: RequestTeachingResponse };

export function canExplain(status: TeachingState['status']) {
  return ['idle', 'delivered', 'local', 'rejected'].includes(status);
}

export function createTeachingOwner(classroom: Established, client: Pick<EducationClient, 'explain'>) {
  const lifetime = new AbortController();
  const listeners = new Set<() => void>();
  let state: TeachingState = { status: 'idle' };
  function publish(next: TeachingState) {
    state = next;
    for (const listener of listeners) listener();
  }
  function current(attempt: Attempt) {
    return !lifetime.signal.aborted && state.status === 'pending' && state.attempt === attempt;
  }
  return {
    classroom,
    snapshot: () => state,
    subscribe(listener: () => void) {
      listeners.add(listener);
      return () => { listeners.delete(listener); };
    },
    dispose() {
      lifetime.abort();
      publish({ status: 'unavailable' });
    },
    async start(conceptId: string) {
      if (!canExplain(state.status)) return;
      const { session, context } = classroom;
      const concept = context.detail.concepts.find(item => item.conceptId === conceptId && item.topicId === session.topicId);
      if (!concept || session.topicId !== context.detail.topicId) return;
      const attempt = { sessionId: session.sessionId, topicId: session.topicId, concept };
      publish({ status: 'pending', attempt });
      try {
        const response = await client.explain(session, { conceptId: concept.conceptId, intent: 'explain' }, lifetime.signal);
        if (current(attempt)) publish({ status: 'delivered', attempt, response });
      } catch (error) {
        if (current(attempt)) publish({ status: error instanceof TeachingError ? error.kind : 'unconfirmed', attempt });
      }
    },
  };
}
