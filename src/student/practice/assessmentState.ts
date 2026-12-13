import type { GetQuestionResponse, ObjectiveId, StudentAnswer, SubmitAnswerRequest,
  SubmitAnswerResponse } from '../../../shared/education/contracts.v1';
import { answerRemaining, AssessmentError, canSubmitQuestion, validAnswer, type EducationClient } from '../api/educationClient';
import type { Established } from '../classroom/teachingState';

interface Submission {
  readonly request: SubmitAnswerRequest;
  readonly body: string;
  readonly started: number;
  readonly wallStart: number;
}

type Failure = AssessmentError['kind'];
type Question = GetQuestionResponse;
export type AssessmentState = { status: 'assessment' } & (
  | { phase: 'issuing' | 'issueUnknown'; objective?: ObjectiveId; reason?: Failure }
  | { phase: 'ready' | 'incompatible'; question: Question; reason?: Failure }
  | { phase: 'submitting' | 'clarify' | 'lost' | 'recovering' | 'unconfirmed' | 'closed';
      question: Question; submission: Submission; reason?: Failure }
  | { phase: 'graded'; question: Question; result: SubmitAnswerResponse }
  | { phase: 'inactive' }
);

export function assessmentActions(classroom: Established, client: Pick<EducationClient, 'question' | 'answer'>,
  signal: AbortSignal, available: () => boolean, current: () => AssessmentState | undefined,
  publish: (state: AssessmentState) => void) {
  const { session, context: { detail } } = classroom;
  let timer: ReturnType<typeof setTimeout> | undefined;
  signal.addEventListener('abort', () => clearTimeout(timer), { once: true });
  const owns = (attempt: AssessmentState) => !signal.aborted && current() === attempt;

  async function issue(objective?: ObjectiveId) {
    const previous = current();
    if (signal.aborted || (!available() && previous?.phase !== 'issueUnknown')) return;
    if (previous?.phase === 'issueUnknown' && objective !== undefined) return;
    const pending: AssessmentState = { status: 'assessment', phase: 'issuing', objective };
    publish(pending);
    if (!owns(pending)) return;
    try {
      const question = await client.question(session, detail, { sessionId: session.sessionId, objectiveId: objective }, signal);
      if (!owns(pending)) return;
      if (question.answerKind !== 'text') {
        const items = question.options ?? question.arrangementItems;
        items.forEach(item => Object.freeze(item));
        Object.freeze(items);
      }
      Object.freeze(question);
      publish({ status: 'assessment', phase: canSubmitQuestion(question) ? 'ready' : 'incompatible', question });
    } catch (error) {
      if (!owns(pending)) return;
      const reason = error instanceof AssessmentError ? error.kind : 'unconfirmed';
      if (reason === 'inactive') publish({ status: 'assessment', phase: 'inactive' });
      else publish({ ...pending, phase: 'issueUnknown', reason });
    }
  }

  async function dispatch(question: Question, submission: Submission, retry: boolean) {
    clearTimeout(timer);
    const pending: AssessmentState = { status: 'assessment', phase: retry ? 'recovering' : 'submitting', question, submission };
    publish(pending);
    if (!owns(pending)) return;
    if (retry && answerRemaining(submission) <= 0) {
      publish({ ...pending, phase: 'closed', reason: 'expired' });
      return;
    }
    try {
      const result = await client.answer(session, detail, question, submission.request, signal, retry ? submission : undefined);
      if (owns(pending)) publish({ status: 'assessment', phase: 'graded', question, result });
    } catch (error) {
      if (!owns(pending)) return;
      const reason = error instanceof AssessmentError ? error.kind : 'unconfirmed';
      if (reason === 'clarify' && question.answerKind === 'text') {
        publish({ ...pending, phase: 'clarify' });
      } else if (!retry && reason === 'inactive') {
        publish({ status: 'assessment', phase: 'inactive' });
      } else if (!retry && (reason === 'local' || reason === 'rejected')) {
        publish({ status: 'assessment', phase: 'ready', question, reason });
      } else if (!retry && reason === 'lost' && answerRemaining(submission) > 0) {
        const lost: AssessmentState = { ...pending, phase: 'lost' };
        timer = setTimeout(() => {
          if (owns(lost)) publish({ ...lost, phase: 'closed', reason: 'expired' });
        }, answerRemaining(submission));
        publish(lost);
      } else {
        const closed = retry || ['conflict', 'stale', 'expired', 'lost'].includes(reason);
        publish({ ...pending, phase: closed ? 'closed' : 'unconfirmed', reason });
      }
    }
  }

  return {
    issue,
    async submit(question: Question, answer: StudentAnswer) {
      const state = current();
      if (signal.aborted || (state?.phase !== 'ready' && state?.phase !== 'clarify')
        || state.question !== question || !validAnswer(question, answer)) return;
      if (state.phase === 'clarify' && answer.kind === 'text' && state.submission.request.answer.kind === 'text'
        && answer.text === state.submission.request.answer.text) return;
      const copy = structuredClone(answer);
      if (copy.kind === 'arrangement') Object.freeze(copy.itemIds);
      const request = Object.freeze({ questionId: question.questionId, questionIssueId: question.questionIssueId,
        answer: Object.freeze(copy), clientRequestId: crypto.randomUUID() });
      const submission = Object.freeze({ request, body: JSON.stringify(request), started: performance.now(), wallStart: Date.now() });
      await dispatch(question, submission, false);
    },
    async retry() {
      const state = current();
      if (signal.aborted || state?.phase !== 'lost') return;
      if (answerRemaining(state.submission) <= 0) {
        clearTimeout(timer);
        publish({ ...state, phase: 'closed', reason: 'expired' });
        return;
      }
      await dispatch(state.question, state.submission, true);
    },
  };
}
