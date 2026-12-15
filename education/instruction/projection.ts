import type { InstructionDisplay, InstructionView, InstructionControl, StepId } from '../../shared/education/instruction.v1';
import type { SessionId, QuestionIssueId } from '../../shared/education/contracts.v1';
import type { Environment } from './commandRepo';
import { recoverResult, type StoredInstruction } from './stateRepo';

function displayOf(result: ReturnType<typeof recoverResult>): InstructionDisplay {
  switch (result.kind) {
    case 'issue':
      return { kind: 'assessment', question: { ...result.question,
        questionIssueId: result.question.questionIssueId as QuestionIssueId } };
    case 'teaching':
      return { kind: 'teaching', response: result.response };
    case 'material': {
      if (!result.material) return { kind: 'notice', reason: 'content_unavailable' };
      const { purpose, text, requestedLanguage, actualLanguage, fallback, trust } = result.material;
      return { kind: 'material', purpose, text, requestedLanguage, actualLanguage, fallback, trust };
    }
    case 'notice':
      switch (result.reason) {
        case 'complete': return { kind: 'complete' };
        case 'assessment_recorded': case 'protected_hold': case 'issue_expired': case 'result_expired':
          return { kind: 'notice', reason: result.reason };
        default: return { kind: 'notice', reason: 'content_unavailable' };
      }
  }
}

export function bounded(view: InstructionView) {
  if (Buffer.byteLength(JSON.stringify(view), 'utf8') > 32_768) throw Error('CONTENT_UNAVAILABLE');
  return view;
}

export function progressRevision(e: Environment) {
  const revision = Number(e.db.prepare('SELECT revision FROM learner_revisions WHERE learner_id=?').get(e.owner.learnerId)?.revision);
  if (!Number.isSafeInteger(revision) || revision < 0) throw Error('Invalid progress revision');
  return revision;
}

export function initialView(e: Environment, protectedNow: boolean, start: boolean): InstructionView {
  return bounded({ schemaVersion: 1, sessionId: e.sessionId as SessionId, revision: 0, stepId: null,
    targetObjectiveId: null, progressRevision: progressRevision(e),
    display: protectedNow ? { kind: 'notice', reason: 'protected_hold' } : { kind: 'uninitialized' },
    controls: start && !protectedNow ? ['start'] : [], resources: [] });
}

/** Reconstruct an exact command, even after another command has advanced the session. */
export function project(e: Environment, state: StoredInstruction, requestId: string): InstructionView {
  const { db, owner, index, sessionId, now } = e;
  const row = db.prepare(`SELECT result_revision, result_step, result_descriptor FROM instruction_commands
    WHERE learner_id=? AND session_id=? AND request_id=? AND state='completed'`)
    .get(owner.learnerId, sessionId, requestId);
  if (!row) throw Error('Instruction result unavailable');
  const descriptor = JSON.parse(String(row.result_descriptor));
  const display = displayOf(recoverResult(db, owner, index, sessionId, requestId, now));
  const controls: InstructionControl[] = display.kind === 'notice' ? [] : descriptor.controls ?? [];
  return bounded({ schemaVersion: 1, sessionId: sessionId as SessionId, revision: Number(row.result_revision),
    stepId: row.result_step as StepId, targetObjectiveId: state.target_objective,
    progressRevision: descriptor.progressRevision ?? progressRevision(e),
    display, controls, resources: [] });
}
