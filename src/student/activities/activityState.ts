import type { CompleteActivityRequest, CompleteActivityResponse, QuestionId, StartActivityRequest,
  StartActivityResponse, SubmittedAnswer } from '../../../shared/education/contracts.v1';
import { ActivityError, compatibleRun, recoveryRemaining, type CompletionClock, type EducationClient } from '../api/educationClient';
import type { Established } from '../classroom/teachingState';
import { answerFor, lamp, type Draft } from './gameRenderers';

type Reason = ActivityError['kind'];
type Completion = CompletionClock & { readonly request: CompleteActivityRequest; readonly sessionId: string };
type Work = { run: StartActivityResponse; drafts: ReadonlyMap<QuestionId, Draft> };
export type Editing = Work & { phase: 'active' | 'clarify'; reason?: Reason; previous?: Completion };
type Pending = Work & { phase: 'completing' | 'lost' | 'recovering' | 'closed'; submission: Completion; reason?: Reason };
export type ActivityState = { status: 'activity' } & (
  | { phase: 'starting' | 'unknown' | 'rejected' | 'inactive'; request: StartActivityRequest; reason?: Reason }
  | { phase: 'unsupported'; run: StartActivityResponse }
  | Editing
  | Pending
  | { phase: 'terminal'; result: CompleteActivityResponse }
);

export function collect({ run, drafts }: Work): SubmittedAnswer[] {
  const responses: SubmittedAnswer[] = [];
  for (const q of run.questions) {
    const answer = answerFor(q, drafts.get(q.questionId));
    if (!answer) continue;
    if (answer.kind === 'arrangement') Object.freeze(answer.itemIds);
    responses.push(Object.freeze({ questionId: q.questionId, answer: Object.freeze(answer) }));
  }
  return responses;
}

export function canFinish(state: Editing) {
  const responses = collect(state);
  return responses.length === state.run.questions.length && (!state.previous
    || JSON.stringify(responses) !== JSON.stringify(state.previous.request.responses));
}

export function activityActions(room: Established, client: Pick<EducationClient, 'startActivity' | 'completeActivity'>,
  signal: AbortSignal, available: () => boolean, current: () => ActivityState | undefined,
  publish: (state: ActivityState) => void) {
  let timer: ReturnType<typeof setTimeout> | undefined;
  signal.addEventListener('abort', () => clearTimeout(timer), { once: true });
  const owns = (state: ActivityState) => !signal.aborted && current() === state;
  const reasonFor = (error: unknown) => error instanceof ActivityError ? error.kind : 'malformed';

  async function begin(recover: boolean) {
    const prior = current();
    if (signal.aborted || (recover ? prior?.phase !== 'unknown' : !available())) return;
    const request = prior?.phase === 'unknown' ? prior.request
      : Object.freeze({ sessionId: room.session.sessionId, activityId: lamp.activityId });
    const pending: ActivityState = { status: 'activity', phase: 'starting', request };
    publish(pending);
    if (!owns(pending)) return;
    try {
      const run = await client.startActivity(room, request, signal, () => owns(pending));
      if (!owns(pending)) return;
      for (const q of run.questions) {
        const items = q.options ?? q.arrangementItems;
        items?.forEach(item => Object.freeze(item));
        if (items) Object.freeze(items);
        Object.freeze(q);
      }
      Object.freeze(run.questions);
      Object.freeze(run);
      if (!compatibleRun(run)) publish({ status: 'activity', phase: 'unsupported', run });
      else publish({ status: 'activity', phase: 'active', run, drafts: new Map() });
    } catch (error) {
      if (!owns(pending)) return;
      const reason = reasonFor(error);
      const rejected = ['local', 'size', 'access', 'media', 'invalid', 'missing'].includes(reason);
      publish({ ...pending, reason, phase: recover ? 'unknown'
        : reason === 'inactive' ? 'inactive' : rejected ? 'rejected' : 'unknown' });
    }
  }

  async function dispatch(work: Work, submission: Completion, retry: boolean, editing?: Editing) {
    clearTimeout(timer);
    const { run, drafts } = work;
    const pending: ActivityState = { status: 'activity', phase: retry ? 'recovering' : 'completing', run, drafts, submission };
    publish(pending);
    if (!owns(pending)) return;
    try {
      if (retry && recoveryRemaining(submission) <= 0) throw new ActivityError('expired');
      const result = await client.completeActivity(room, run, submission.request, signal, () => owns(pending), submission, retry);
      if (owns(pending)) publish({ status: 'activity', phase: 'terminal', result });
    } catch (error) {
      if (!owns(pending)) return;
      const reason = reasonFor(error);
      if (reason === 'clarify') {
        // The exact unscored response follows the backend's committed replay check.
        publish({ status: 'activity', phase: 'clarify', run, drafts, previous: submission });
      } else if (!retry && editing && ['local', 'size', 'invalid', 'media', 'access'].includes(reason)) {
        publish({ ...editing, status: 'activity', reason });
      } else if (!retry && reason === 'lost' && recoveryRemaining(submission) > 0) {
        const lost: ActivityState = { ...pending, phase: 'lost', reason };
        timer = setTimeout(() => {
          if (owns(lost)) publish({ ...lost, phase: 'closed', reason: 'expired' });
        }, recoveryRemaining(submission));
        publish(lost);
      } else {
        publish({ ...pending, phase: 'closed', reason });
      }
    }
  }

  async function finish(state: ActivityState, mode: CompleteActivityRequest['completion']) {
    if (!owns(state) || (state.phase !== 'active' && state.phase !== 'clarify')) return;
    const started = performance.now();
    const wallStart = Date.now();
    if (mode === 'complete' && !canFinish(state)) return;
    const responses = collect(state);
    Object.freeze(responses);
    const request = Object.freeze({ clientRequestId: crypto.randomUUID(), responses, completion: mode });
    const submission = Object.freeze({ runId: state.run.activityRunId, sessionId: state.run.sessionId,
      started, wallStart, request, body: JSON.stringify(request) });
    if (owns(state)) await dispatch(state, submission, false, state);
  }

  return {
    start: () => begin(false),
    recoverStart: () => begin(true),
    edit(run: StartActivityResponse, id: QuestionId, draft: Draft) {
      const state = current();
      if (signal.aborted || (state?.phase !== 'active' && state?.phase !== 'clarify') || state.run !== run) return;
      const question = run.questions.find(q => q.questionId === id);
      if (!question) return;
      const answer = answerFor(question, draft);
      const value = question.answerKind === 'text' && typeof draft === 'string' ? draft
        : answer && answer.kind !== 'text' ? answer : undefined;
      if (value === undefined) return;
      publish({ ...state, reason: undefined, drafts: new Map(state.drafts).set(id, value) });
    },
    finish: (state: ActivityState) => finish(state, 'complete'),
    confirmIncomplete: (state: ActivityState) => finish(state, 'incomplete'),
    async retry() {
      const state = current();
      if (signal.aborted || state?.phase !== 'lost') return;
      if (recoveryRemaining(state.submission) <= 0) {
        clearTimeout(timer);
        publish({ ...state, phase: 'closed', reason: 'expired' });
        return;
      }
      await dispatch(state, state.submission, true);
    },
  };
}
