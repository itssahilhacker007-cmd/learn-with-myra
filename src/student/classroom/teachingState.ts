import { supportsLamp } from '../activities/gameRenderers';
import { activityActions, type ActivityState } from '../activities/activityState';
import type { Concept, RequestTeachingResponse, SessionId, TopicId } from '../../../shared/education/contracts.v1';
import { type EducationClient, type TeachingInput, TeachingError } from '../api/educationClient';
import { assessmentActions, type AssessmentState } from '../practice/assessmentState';
import type { SessionState } from './sessionState';

import { conversationActions, type ConversationState } from './conversationState';

export type Established = Extract<SessionState, { status: 'established' }>;
interface Attempt {
  sessionId: SessionId;
  topicId: TopicId;
  concept: Concept;
  request: Readonly<TeachingInput>;
}
export type TeachingState =
  | { status: 'idle' | 'unavailable' }
  | { status: 'pending' | TeachingError['kind']; attempt: Attempt; contentUnavailable?: boolean }
  | { status: 'delivered'; attempt: Attempt; response: RequestTeachingResponse };

export function canExplain(status: TeachingState['status']) {
  return ['idle', 'delivered', 'local', 'rejected'].includes(status);
}

export type ClassroomOperation = TeachingState | ConversationState | AssessmentState | ActivityState;

// Only an explicit session rejection can release a blocked classroom.
// A retry window closing says nothing about the lifetime of the session.
export function sessionInactive(state: ClassroomOperation): boolean {
  if (state.status === 'message') return state.outcome === 'inactive';
  if (state.status === 'assessment' || state.status === 'activity') {
    return state.phase === 'inactive' || ('reason' in state && state.reason === 'inactive');
  }
  return state.status === 'inactive';
}

export function canStartOperation(state: ClassroomOperation) {
  if (state.status === 'activity') return state.phase === 'terminal' || state.phase === 'rejected';
  if (state.status === 'assessment') return state.phase === 'graded';
  return state.status === 'message' ? ['local', 'rejected', 'delivered'].includes(state.outcome) : canExplain(state.status);
}

export function createTeachingOwner(classroom: Established, client: Pick<EducationClient, 'teach'> & Partial<Pick<EducationClient, 'message' | 'question' | 'answer' | 'startActivity' | 'completeActivity'>>) {
  const lifetime = new AbortController();
  const listeners = new Set<() => void>();
  let state: ClassroomOperation = { status: 'idle' };
  function publish(next: ClassroomOperation) {
    state = next;
    for (const listener of listeners) listener();
  }
  function current(attempt: Attempt) {
    return !lifetime.signal.aborted && state.status === 'pending' && state.attempt === attempt;
  }
  const conversation = client.message && conversationActions(classroom.session, { message: client.message }, lifetime.signal,
    () => canStartOperation(state), () => state.status === 'message' ? state : undefined, publish);
  const practice = client.question && client.answer && assessmentActions(classroom,
    { question: client.question, answer: client.answer }, lifetime.signal, () => canStartOperation(state),
    () => state.status === 'assessment' ? state : undefined, publish);
  const activity = client.startActivity && client.completeActivity && classroom.session.state === 'active'
    && supportsLamp(classroom) ? activityActions(classroom,
      { startActivity: client.startActivity, completeActivity: client.completeActivity }, lifetime.signal,
      () => canStartOperation(state), () => state.status === 'activity' ? state : undefined, publish) : undefined;
  return {
    activity,
    practice,
    conversation,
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
    async start(conceptId: string, hintLevel?: TeachingInput['hintLevel']) {
      if (!canStartOperation(state)) return;
      const { session, context } = classroom;
      const concept = context.detail.concepts.find(item => item.conceptId === conceptId && item.topicId === session.topicId);
      if (!concept || session.topicId !== context.detail.topicId) return;
      const request: TeachingInput = hintLevel === undefined
        ? { conceptId: concept.conceptId, intent: 'explain' }
        : { conceptId: concept.conceptId, intent: 'hint', hintLevel };
      const attempt = Object.freeze({ sessionId: session.sessionId, topicId: session.topicId, concept, request: Object.freeze(request) });
      publish({ status: 'pending', attempt });
      try {
        if (!current(attempt)) return;
        const response = await client.teach(session, attempt.request, lifetime.signal);
        if (current(attempt)) publish({ status: 'delivered', attempt, response });
      } catch (error) {
        if (current(attempt)) publish({ status: error instanceof TeachingError ? error.kind : 'unconfirmed', attempt,
          ...(error instanceof TeachingError && error.contentUnavailable && { contentUnavailable: true }) });
      }
    },
  };
}
