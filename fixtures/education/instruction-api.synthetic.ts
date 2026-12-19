import type { InstructionCommand, InstructionView, PostInstructionRequest } from '../../shared/education/instruction.v1';
import type { EducationApiError, SubmitAnswerRequest } from '../../shared/education/contracts.v1';

const uuid = (n: number) => `00000000-0000-4000-8000-${String(n).padStart(12, '0')}`;
const target = 'demo:objective:describe-light';
const turning = 'demo:objective:describe-turning';
const empty: InstructionView = {
  schemaVersion: 1, sessionId: `session:${uuid(1)}`, revision: 0, stepId: null, targetObjectiveId: null,
  progressRevision: 0, display: { kind: 'uninitialized' }, controls: ['start'], resources: [],
};
export function instructionBody(view: InstructionView, command: InstructionCommand, clientRequestId: string): PostInstructionRequest {
  return { clientRequestId, expectedRevision: view.revision, expectedStepId: view.stepId, command };
}
const guide: InstructionView = {
  ...empty, revision: 1, stepId: `step:${uuid(2)}`, targetObjectiveId: target,
  display: { kind: 'material', purpose: 'guide', text: 'Which marked side faces the fixed lamp now?',
    requestedLanguage: 'en', actualLanguage: 'en', fallback: false, trust: 'synthetic' },
  controls: ['reply','continue','doubt','explain','help','check','finish'],
};
const support: InstructionView = { ...guide, revision: 2, stepId: `step:${uuid(3)}`,
  targetObjectiveId: turning, controls: ['reply','continue','doubt','explain','help','return','finish'] };
const assessment: InstructionView = { ...guide, revision: 2, stepId: `step:${uuid(4)}`, controls: [],
  display: { kind: 'assessment', question: { questionId: 'demo:question:lamp-text', questionIssueId: `issue:${uuid(5)}`,
    objectiveId: target, prompt: 'Name the side facing the fixed lamp.', answerKind: 'text' } } };
const start = instructionBody(empty, { kind: 'start', objectiveId: target }, uuid(6));
const answer: SubmitAnswerRequest = { questionId: 'demo:question:lamp-text', questionIssueId: `issue:${uuid(5)}`,
  clientRequestId: uuid(7), answer: { kind: 'text', text: 'I am unsure.' } };
const error = (code: EducationApiError['error']['code'], message: string): EducationApiError => ({ error: { code, message } });
const material = { kind: 'material', requestedLanguage: 'en', actualLanguage: 'en', fallback: false, trust: 'synthetic' } as const;
const turningGuide: InstructionView = { ...guide, targetObjectiveId: turning, controls: ['reply','continue','doubt','explain','help','finish'],
  display: { ...material, purpose: 'guide', text: 'What changes when you turn the marked ball while keeping the lamp still?' } };
const worked: InstructionView = { ...guide, revision: 2, stepId: `step:${uuid(8)}`,
  display: { ...material, purpose: 'example',
    text: 'In this fictional model, turn a marked ball while keeping the lamp still. Compare the mark before and after.' } };
const explanation: InstructionView = { ...guide, revision: 2, stepId: `step:${uuid(9)}`,
  display: { ...material, purpose: 'guided_steps',
    text: 'Hold the lamp still. Mark one point on the ball. Turn the ball slowly and watch that point.' } };

/** Independent examples. Each retry retains both the request ID and the exact payload. */
export const instructionExamples = {
  uninitialized: empty,
  start: { request: start, response: guide },
  guidingPrompt: guide,
  help: { request: instructionBody(guide, { kind: 'help' }, uuid(10)),
    response: { ...guide, revision: 2, stepId: `step:${uuid(11)}`, display: { ...material, purpose: 'clue',
      text: 'Look at which marked side faces the fixed lamp.' } } satisfies InstructionView },
  explanation: { request: instructionBody(guide, { kind: 'explain' }, uuid(12)), response: explanation },
  reply: { request: instructionBody(guide, { kind: 'reply', text: 'I see the paper mark.' }, uuid(13)), response: worked },
  detour: { request: instructionBody(turningGuide, { kind: 'help' }, uuid(14)), response: support },
  return: { request: instructionBody(support, { kind: 'return' }, uuid(15)),
    response: { ...turningGuide, revision: 3, stepId: `step:${uuid(16)}` } satisfies InstructionView },
  assessment,
  recorded: { ...assessment, progressRevision: 1, display: { kind: 'notice', reason: 'assessment_recorded' }, controls: ['continue'] } satisfies InstructionView,
  uncertainty: { request: answer, status: 422, response: error('CONTENT_UNAVAILABLE',
    'Answer could not be graded. Please clarify and retry.') },
  protected: { ...guide, display: { kind: 'notice', reason: 'protected_hold' }, controls: [] } satisfies InstructionView,
  expiredResult: { ...guide, display: { kind: 'notice', reason: 'result_expired' } } satisfies InstructionView,
  expiredIssue: { ...assessment, display: { kind: 'notice', reason: 'issue_expired' },
    controls: ['continue','finish'] } satisfies InstructionView,
  conflict: { request: instructionBody(guide, { kind: 'continue' }, uuid(17)), status: 409,
    response: error('IDEMPOTENCY_CONFLICT', 'Refresh the instructional step.') },
  duplicate: { request: start, response: guide },
  completion: { request: instructionBody(guide, { kind: 'finish' }, uuid(18)),
    response: { ...guide, revision: 2, stepId: `step:${uuid(19)}`, display: { kind: 'complete' }, controls: [] } satisfies InstructionView },
  unavailableOptionalResource: worked,
};
