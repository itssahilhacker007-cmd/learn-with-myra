import type { InstructionCommand, InstructionView, PostInstructionRequest } from '../../../shared/education/instruction.v1';
import type { GetQuestionResponse, StudentAnswer, SubmitAnswerRequest } from '../../../shared/education/contracts.v1';
import { AssessmentError, InstructionError, answerRemaining, remainingMessageRecovery, validAnswer,
  type EducationClient } from '../api/educationClient';
import type { Established } from './teachingState';

type Operation = { started:number; wallStart:number } & (
  | { kind:'instruction'; request:PostInstructionRequest }
  | { kind:'answer'; question:GetQuestionResponse; request:SubmitAnswerRequest; body:string }
);
type State = {
  busy:boolean; view?:InstructionView; message?:string; retry?:boolean; previous?:StudentAnswer; ended?:boolean;
};
const messages = {
  model:'Local AI may still be preparing. You can use the available lesson steps or ask again later.',
  access:'Student access has ended. Reopen the student application.',
  inactive:'This session is no longer active.',
  refresh:'Delivery could not be confirmed. Refresh the board before continuing.',
  invalid:'The lesson could not be displayed. Check your input or refresh the board.',
  lost:'Delivery was interrupted. Retry the exact request or refresh the board.',
};

// One owner per visible session. No text, issue or command history survives disposal.
export function instructionOwner(room:Established, client:Pick<EducationClient,'answer'|'instruction'>,
  accessLost:()=>void) {
  let state:State = {busy:false};
  let active:AbortController | undefined;
  let disposed = false;
  let retry:Operation | undefined;
  let revision = -1;
  let step:InstructionView['stepId'] = null;
  const listeners = new Set<()=>void>();
  const publish = (next:State) => {
    state = next;
    for (const listener of listeners) listener();
  };
  const remaining = (op:Operation) => op.kind === 'answer' ? answerRemaining(op) : remainingMessageRecovery(op);

  async function run(op?:Operation, replay = false) {
    if (disposed || active || state.ended) return;
    retry = undefined;
    const controller = active = new AbortController();
    const signal = controller.signal;
    publish({busy:true});
    let message:string | undefined;
    let feedback:string | undefined;
    let previous:StudentAnswer | undefined;
    try {
      if (op && replay && remaining(op) <= 0) {
        message = 'The retry window closed. Showing the current step.';
      } else if (op) {
        try {
          if (op.kind === 'answer') {
            const grade = await client.answer(room.session,room.context.detail,op.question,op.request,signal,
              replay ? op : undefined);
            feedback = grade.feedback;
          } else {
            const view = await client.instruction(room,signal,op.request);
            if (signal.aborted) return;
            if (!replay && view.revision === op.request.expectedRevision + 1 &&
              view.stepId !== op.request.expectedStepId && view.revision > revision) {
              revision = view.revision;
              step = view.stepId;
              publish({busy:false,view});
              return;
            }
          }
        } catch (error) {
          if (signal.aborted) return;
          if (error instanceof InstructionError && (error.kind === 'access' || error.kind === 'inactive')) throw error;
          if ((error instanceof InstructionError || error instanceof AssessmentError) && error.kind === 'lost' &&
            !replay && remaining(op)>0) {
            retry = op;
            publish({busy:false,message:messages.lost,retry:true});
            return;
          }
          if (error instanceof AssessmentError && error.kind === 'clarify' && op.kind === 'answer') {
            message = 'Your answer was not graded. Please clarify your answer.';
            previous = op.request.answer;
          } else if (error instanceof InstructionError) {
            message = error.kind === 'clarify' ? error.message : messages[error.kind];
          } else message = 'We could not confirm this submission. Check the current lesson step.';
        }
      }
      // Reconcile assessments, stale commands, ambiguous responses and exact replays via read-only GET.
      signal.throwIfAborted();
      const stepBeforeRead = step;
      const view = await client.instruction(room,signal);
      if (signal.aborted) return;
      if (view.revision < revision || (view.revision === revision && view.stepId !== step))
        throw new InstructionError('refresh');
      revision = view.revision;
      step = view.stepId;
      if (feedback && view.display.kind === 'notice' && view.display.reason === 'assessment_recorded' &&
        view.stepId === stepBeforeRead) message = feedback;
      if (view.display.kind === 'notice' && view.display.reason === 'protected_hold') message = undefined;
      if (previous && (op?.kind !== 'answer' || view.display.kind !== 'assessment' ||
        view.display.question.questionIssueId !== op.question.questionIssueId)) {
        previous = undefined;
        message = undefined;
      }
      publish({busy:false,view,message,previous});
    } catch (error) {
      if (signal.aborted) return;
      const kind = error instanceof InstructionError ? error.kind : 'refresh';
      if (kind === 'access') accessLost();
      publish({busy:false,message:kind === 'clarify' ? 'Please clarify your question.' : messages[kind],
        ended:kind === 'inactive' || kind === 'access'});
    } finally {
      if (active === controller) active = undefined;
    }
  }
  return {
    snapshot:()=>state,
    subscribe(listener:()=>void) { listeners.add(listener); return () => {listeners.delete(listener);}; },
    refresh:()=>run(),
    retry:()=>retry && run(retry,true),
    send(view:InstructionView,command:InstructionCommand) {
      if (view !== state.view || !view.controls.includes(command.kind)) return;
      return run({kind:'instruction',started:performance.now(),wallStart:Date.now(),
        request:{clientRequestId:crypto.randomUUID(), expectedRevision:view.revision, expectedStepId:view.stepId, command}});
    },
    async submit(question:GetQuestionResponse,answer:StudentAnswer) {
      const display = state.view?.display;
      if (display?.kind !== 'assessment' || display.question !== question || !validAnswer(question,answer)) return;
      const request = {clientRequestId:crypto.randomUUID(),questionId:question.questionId,
        questionIssueId:question.questionIssueId,answer:structuredClone(answer)};
      await run({kind:'answer',question,request,body:JSON.stringify(request),started:performance.now(),wallStart:Date.now()});
    },
    dispose() {
      disposed = true;
      active?.abort();
      retry = undefined;
      listeners.clear();
      state = {busy:false};
    },
  };
}
