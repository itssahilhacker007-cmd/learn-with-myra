import type { ObjectiveId } from '../../shared/education/contracts.v1';
import type { InstructionControl, InstructionView, PostInstructionRequest } from '../../shared/education/instruction.v1';
import { fail } from '../api/errors';
import { safeFallback } from '../teaching/policy';
import type { EducationApiServices } from '../api/types';
import { assessmentProtectionSnapshot } from '../storage/assessmentProtection';
import { requireActiveCurriculumSession } from '../storage/questionRepo';
import { writeTransaction } from '../storage/transaction';
import { applyInTransaction, type Action } from './checkRepo';
import { lookupCommand, type Environment, type InstructionRequest, type NextStep } from './commandRepo';
import { readObjectiveEvidence, type PlanningSignal } from './evidence';
import { correction } from './correction';
import { asksForRotationCause, conversationMove, replyIntent, type ConversationMove, canExplain, doubtScope, practiceQuestion, rotateExplanation, supportControls, type ProjectedStep } from './guidance';
import { resolveMaterial, resolveRelations } from './relationships';
import { currentInstruction } from './stateRepo';
import { bounded, initialView, project, progressRevision } from './projection';
import type { MaterialPurpose } from './types';

const priorities: Record<PlanningSignal, MaterialPurpose[]> = {
  unknown: ['guide', 'diagnostic', 'example'],
  recent_success: ['reinforcement', 'example', 'guide'],
  recent_difficulty: ['alternative_explanation', 'example', 'guide'],
  mixed_evidence: ['diagnostic', 'guide', 'example'],
};
const helpLevels: MaterialPurpose[] = ['clue', 'detail', 'guided_steps'];
const explanations: MaterialPurpose[] = ['alternative_explanation', 'guided_steps', 'example'];

function snapshot(e: Environment) {
  const { db, owner, index, sessionId, now } = e;
  const session = requireActiveCurriculumSession(db, owner, sessionId, index, now);
  const state = currentInstruction(db, owner, index, sessionId, now);
  const catalog = index.instruction();
  const protection = assessmentProtectionSnapshot(db, owner, now);
  const budget = db.prepare(`SELECT count(*) AS used,
    max(CASE WHEN state='pending' AND expires_ms>? THEN request_id END) AS pending
    FROM instruction_commands WHERE learner_id=? AND session_id=?`).get(now, owner.learnerId, sessionId)!;
  const remaining = 256 - Number(budget.used);
  const preferred = session.requestedLanguage === 'mr' ? 'mr' : 'en';
  const materials = (catalog?.materials ?? []).filter(m => !m.misconception && m.scope.topicId === session.topicId)
    .sort((a, b) => Number(b.language === preferred) - Number(a.language === preferred)
      || (a.id < b.id ? -1 : a.id > b.id ? 1 : 0));

  function select(objective: ObjectiveId, purposes: MaterialPurpose[], concept?: string | null) {
    for (const purpose of purposes) {
      const material = materials.find(m => m.scope.objectiveId === objective && m.purpose === purpose
        && (!concept || m.scope.conceptId === concept));
      if (material) return material;
    }
  }
  function guidance(objective: ObjectiveId, concept?: string | null) {
    const evidence = readObjectiveEvidence(db, owner, index, sessionId, objective, now);
    return select(objective, priorities[evidence.signal], concept);
  }
  function explanation(objective: ObjectiveId, concept?: string | null, projected?: ProjectedStep) {
    const candidates = explanations.flatMap(purpose => materials.filter(m => m.scope.objectiveId === objective
      && m.purpose === purpose && (!concept || m.scope.conceptId === concept)));
    return rotateExplanation(e, candidates, catalog?.materials ?? [], projected);
  }
  function canReturn(target: ObjectiveId, support: NonNullable<NextStep['support']>) {
    const edge = catalog?.relations.find(r => r.id === support.relation);
    if (!edge || edge.returnObjectiveId !== target || edge.source.objectiveId !== target
      || edge.destination.topicId !== session.topicId || edge.destination.objectiveId !== support.objective
      || (edge.destination.conceptId ?? null) !== support.concept
      || !['supports','prerequisite'].includes(edge.kind)
      || !resolveRelations(db, owner, index, sessionId, target, edge.source.conceptId, edge.kind, now)
        .some(r => r.id === edge.id)) return false;
    const m = guidance(target);
    return !!m && !!resolveMaterial(db, owner, index, sessionId, target, m.id, now, true);
  }
  function detour(objective: ObjectiveId) {
    const relations = (catalog?.relations ?? []).filter(r => r.source.objectiveId === objective
      && (r.kind === 'prerequisite' || r.kind === 'supports') && r.destination.topicId === session.topicId
      && r.returnObjectiveId === objective).sort((a,b) => a.id < b.id ? -1 : a.id > b.id ? 1 : 0);
    for (const relation of relations) {
      if (!canReturn(objective, { relation: relation.id, objective: relation.destination.objectiveId,
        concept: relation.destination.conceptId ?? null })) continue;
      const material = select(relation.destination.objectiveId, priorities.unknown, relation.destination.conceptId);
      if (material) return { type: 'material' as const, alternate: true, material: material.id, relation: relation.id };
    }
  }
  function question(objective: ObjectiveId) {
    const aligned = (catalog?.alignments ?? []).filter(a => a.scope.objectiveId === objective
      && a.scope.topicId === session.topicId);
    if (!aligned.length) return;
    return practiceQuestion(e, objective, aligned, readObjectiveEvidence(db, owner, index, sessionId, objective, now));
  }

  function controls(target: ObjectiveId, revision: number, depth: number, support: NextStep['support'],
    slots: number, projected?: ProjectedStep): InstructionControl[] {
    const capacity = supportControls(revision, slots, !support || canReturn(target, support));
    if (!capacity.finish) return [];
    if (!capacity.return) return ['finish'];
    if (support && !capacity.optional) return ['return', 'finish'];
    const objective = support?.objective ?? target;
    const concept = support?.concept;
    const allowed: InstructionControl[] = [];
    if (select(objective, ['example','reinforcement','guide','diagnostic'], concept)) allowed.push('reply');
    const targeted = !support && correction(e, objective, undefined, projected);
    if (targeted || guidance(objective, concept)) allowed.push('continue');
    const alternative = explanation(objective, concept, projected);
    // Preserve the existing generation path where no explanatory material is authored.
    const canGenerate = !support && !select(objective, explanations, concept);
    if (!support || alternative || select(objective, ['guide','diagnostic'], concept)) allowed.push('doubt');
    if ((targeted || canGenerate || alternative) && canExplain(e, revision, projected)) allowed.push('explain');
    if (depth < 3 && (select(objective, [helpLevels[depth]], concept) || (!support && capacity.optional && detour(target)))) {
      allowed.push('help');
    }
    if (support) allowed.push('return');
    // Reserve issue, reconciliation and finish. At revision 126 reconciliation itself completes.
    else if ((slots >= 3 || revision === 126) && question(target)) allowed.push('check');
    allowed.push('finish');
    return allowed;
  }

  function available(requestId?: string): InstructionControl[] {
    const reclaim = requestId && budget.pending === requestId;
    const slots = remaining + (reclaim ? 1 : 0);
    if ((budget.pending && !reclaim) || slots <= 0 || state?.stage === 'complete') return [];
    if (protection.activeIds.length) return [];
    if (!state) return (catalog?.materials.some(m => m.misconception && (!session.objectiveId || session.objectiveId === m.scope.objectiveId)
      && m.scope.topicId === session.topicId && correction(e, m.scope.objectiveId)) || materials.some(m => (!session.objectiveId || m.scope.objectiveId === session.objectiveId)
      && priorities.unknown.includes(m.purpose))) ? ['start'] : [];
    if (state.outstanding_issue) {
      const issue = db.prepare('SELECT state, expires_at_ms FROM question_issues WHERE learner_id=? AND session_id=? AND issue_id=?')
        .get(owner.learnerId, sessionId, state.outstanding_issue);
      if (issue?.state === 'answered') return ['continue'];
      if (issue && (issue.state === 'expired' || Number(issue.expires_at_ms) <= now)) {
        return state.revision === 127 || slots === 1 ? ['finish'] : ['continue','finish'];
      }
      return [];
    }
    const previous = db.prepare('SELECT delivery_epoch FROM instruction_commands WHERE learner_id=? AND session_id=? AND request_id=?')
      .get(owner.learnerId, sessionId, state.current_request);
    if (previous?.delivery_epoch !== protection.epoch) {
      if (state.revision === 127 || slots === 1) return ['finish'];
      if (!state.support_objective) return ['continue', 'finish'];
      return canReturn(state.target_objective, { objective: state.support_objective, relation: state.detour_relation!,
        concept: state.support_concept }) ? ['return', 'finish'] : ['finish'];
    }
    return controls(state.target_objective, state.revision, state.assistance_depth, state.support_objective
      ? { objective: state.support_objective, relation: state.detour_relation!, concept: state.support_concept } : undefined, slots);
  }

  function selectAction(r: InstructionRequest, move?: ConversationMove, questionReply = false): Action | 'generate' {
    const target = r.objective;
    const objective = state?.support_objective ?? target;
    const concept = state?.support_concept;
    if (r.kind === 'finish') return { type: 'finish' };
    if (r.kind === 'check') return { type: 'issue', question: question(target)! };
    if (state?.outstanding_issue && r.kind === 'continue') {
      const issue = db.prepare('SELECT state FROM question_issues WHERE learner_id=? AND session_id=? AND issue_id=?')
        .get(owner.learnerId, sessionId, state.outstanding_issue);
      if (issue?.state === 'answered') {
        if (state.revision === 127) return { type: 'consume' };
        const result = db.prepare(`SELECT a.attempt_id,o.sequence FROM assessment_attempts a
          JOIN assessment_attempt_order o USING(attempt_id) WHERE learner_id=? AND session_id=? AND issue_id=?`)
          .get(owner.learnerId, sessionId, state.outstanding_issue);
        if (!result) throw Error('Missing assessment outcome');
        const exact = { issue: state.outstanding_issue, attempt: String(result.attempt_id), sequence: Number(result.sequence) };
        return { type: 'consume', material: correction(e,target,exact)?.material.id ?? guidance(target)?.id };
      }
    }
    if (!state?.support_objective && ['start','continue','explain'].includes(r.kind)) {
      const selected = correction(e, target);
      if (selected) return { type: 'material', material: selected.material.id, alternate: true };
    }
    if (move && ['simpler','recover','example','change','observe'].includes(move)) {
      const preferred: MaterialPurpose[] = move === 'example' ? ['example']
        : move === 'recover' ? ['alternative_explanation','example','guided_steps']
        : move === 'simpler' ? ['alternative_explanation','guided_steps','example']
        : move === 'observe' ? ['diagnostic','guide'] : ['diagnostic','example','guided_steps','guide'];
      const options = preferred.flatMap(purpose => materials.filter(m => m.scope.objectiveId === objective
        && m.purpose === purpose && (!concept || m.scope.conceptId === concept)));
      const selected = rotateExplanation(e, options, catalog?.materials ?? []);
      if (selected) return { type:'material', material:selected.id, alternate:true };
      fail(422,'CONTENT_UNAVAILABLE', session.requestedLanguage === 'mr'
        ? 'दुसरे साहित्य उपलब्ध नाही. कोणता भाग पुन्हा पाहूया?'
        : 'I don’t have another version here. Which part shall we revisit?');
    }
    let material;
    switch (questionReply ? 'doubt' : r.kind) {
      case 'return': material = guidance(target); break;
      case 'help':
        material = select(objective, [helpLevels[state!.assistance_depth]], concept);
        if (!material && !state?.support_objective) {
          const support = detour(target);
          if (support) return support;
        }
        break;
      case 'explain': case 'doubt':
        // A free-form doubt has no exact admitted explanation unless support is restricted to a detour.
        if (r.kind === 'explain' || state?.support_objective) material = explanation(objective, concept);
        if (!material && state?.support_objective && (r.kind === 'doubt' || questionReply)) {
          material = select(objective, ['guide','diagnostic'], concept);
        }
        if (!material && !state?.support_objective) return 'generate';
        break;
      case 'reply': {
        const options = (['example','diagnostic','reinforcement','guide'] as const).flatMap(purpose =>
          materials.filter(m => m.scope.objectiveId === objective && m.purpose === purpose
            && (!concept || m.scope.conceptId === concept)));
        // A sparse objective may have only the current guide. Keep the answer
        // ungraded and use the existing scoped evidence path outside detours.
        material = rotateExplanation(e, options, catalog?.materials ?? []);
        if (!material && !state?.support_objective) return 'generate';
        if (!material) fail(422,'CONTENT_UNAVAILABLE',session.requestedLanguage === 'mr'
          ? 'कोणता भाग पुन्हा पाहूया?' : 'Which part shall we revisit?');
        break;
      }
      default: material = guidance(objective, concept);
    }
    if (!material) throw Error('CONTENT_UNAVAILABLE');
    return { type: 'material', material: material.id, alternate: true };
  }
  function after(request: InstructionRequest) {
    const slots = remaining - (budget.pending === request.requestId ? 0 : 1);
    return (next: NextStep): InstructionControl[] => {
      if (next.stage === 'complete' || next.stage === 'check') return [];
      return controls(request.objective, request.revision + 1, next.depth ?? 0, next.support, slots,
        { kind: request.kind, next });
    };
  }
  return { session, state, protection, available, selectAction, after, remaining, pending: budget.pending };
}

export function getInstruction(e: Environment): InstructionView {
  e.db.execTrusted('BEGIN');
  try {
    const { state, protection, available } = snapshot(e);
    const controls = available();
    const view = state ? project(e, state, state.current_request)
      : initialView(e, protection.activeIds.length > 0, controls.includes('start'));
    const result = bounded({ ...view, progressRevision: progressRevision(e), controls });
    e.db.execTrusted('COMMIT');
    return result;
  } catch (error) {
    if (e.db.isTransaction) e.db.execTrusted('ROLLBACK');
    throw error;
  }
}

function committed(e: Environment, id: string) {
  const state = currentInstruction(e.db, e.owner, e.index, e.sessionId, e.now);
  if (!state) throw Error('Instruction result unavailable');
  return project(e, state, id);
}

export async function postInstruction(services: EducationApiServices, owner: Environment['owner'],
  sessionId: string, body: PostInstructionRequest, signal: AbortSignal): Promise<InstructionView> {
  const { db, index, ledger, clock } = services;
  const { command, clientRequestId: requestId, expectedRevision: revision, expectedStepId: step } = body;
  const env = (now: number): Environment => ({ db, index, owner, sessionId, now });

  function prepare(now: number) {
    const e = env(now);
    const current = snapshot(e);
    const { state, session } = current;
    const objective = command.kind === 'start' ? command.objectiveId : state?.target_objective;
    if (!objective) throw Error('Stale instructional step');
    const request: InstructionRequest = { kind: command.kind, requestId, revision, step, objective };
    e.publicCommand = { payload: command, controls: current.after(request) };
    if (lookupCommand(e, ledger, request) === 'completed') return { view: committed(e, requestId) };
    if ((state?.revision ?? 0) !== revision || (state?.step_id ?? null) !== step) throw Error('Stale instructional step');
    if (current.protection.activeIds.length || (current.pending && current.pending !== requestId)) throw Error('BUSY');
    if (!index.objectivesFor(session.topicId).some(o => o.objectiveId === objective)
      || (session.objectiveId && session.objectiveId !== objective)) throw Error('NOT_FOUND');
    if (!current.available(requestId).includes(command.kind)) {
      if (current.remaining <= 0) throw Error('BUSY');
      if (command.kind === 'start') throw Error('CONTENT_UNAVAILABLE');
      throw Error('Stale instructional step');
    }
    // A redirect is a non-scoring refusal, never a completed participation event.
    // Check the active support scope as well as the normal generation path.
    let scope: ReturnType<typeof doubtScope> = 'in_scope';
    const text = command.kind === 'doubt' || command.kind === 'reply' ? command.text : '';
    const move = conversationMove(text);
    const mr = session.requestedLanguage === 'mr';
    if (move === 'pause' || move === 'reread') {
      // Pause and explicit rereading recover only the authorized current step. No completion, reservation or implicit resume.
      return { view: bounded({ ...project(e, state!, state!.current_request),
        progressRevision: progressRevision(e), controls: current.available() }) };
    }
    let questionReply = false;
    if (command.kind === 'doubt' || command.kind === 'reply') {
      const active = state?.support_objective ?? objective;
      const concept = state?.support_concept;
      const explanations = new Set(index.instruction()?.materials.filter(m => !m.misconception
        && m.scope.objectiveId === active && m.scope.topicId === session.topicId
        && (!concept || m.scope.conceptId === concept)).map(m => m.record));
      const evidence = index.recordsFor('objective', active)
        .filter(record => record.topicId === session.topicId && (!concept || record.conceptIds.some(id => id === concept))
          && (record.kind === 'evidence' || record.kind === 'fact'
            || (record.kind === 'explanation' && explanations.has(record.recordKey))))
        .map(record => record.text);
      const intent = command.kind === 'reply' ? replyIntent(text, evidence) : doubtScope(text, evidence);
      questionReply = command.kind === 'reply' && intent === 'in_scope';
      scope = intent === 'participation' ? 'in_scope' : intent;
      if (scope !== 'in_scope') {
        const language = session.requestedLanguage;
        const message = scope === 'ambiguous'
          ? (language === 'mr' ? 'या धड्यातील कोणत्या भागाबद्दल तू विचारत आहेस?' : 'Which part of this lesson do you mean?')
          : safeFallback(language, scope).text;
        fail(422, 'CONTENT_UNAVAILABLE', message);
      }
      if (asksForRotationCause(text)) {
        fail(422,'CONTENT_UNAVAILABLE',mr
          ? 'वस्तू का फिरते हे धड्यात दिलेले नाही. ती फिरताना काय बदलते ते पाहूया का?'
          : 'The lesson does not say what makes it turn. Shall we look at what changes as it turns?');
      }
    }
    const action = current.selectAction(request, move, questionReply);
    if (action === 'generate') {
      const display = project(e, state!, state!.current_request).display;
      const guided = {
        move: move === 'recap' || move === 'bounds' || move === 'predict' || move === 'meaning'
          || move === 'reason' ? move : 'direct',
        currentMaterial: display.kind === 'material' && display.text.length <= 600 ? display.text : undefined,
        previousExplanation: display.kind === 'teaching' ? display.response.explanation : undefined,
      } as const;
      return { request, session, scope, guided, depth: state!.assistance_depth, publicCommand: e.publicCommand } as const;
    }
    applyInTransaction(e, ledger, request, action);
    return { view: committed(e, requestId) };
  }

  signal.throwIfAborted();
  const result = writeTransaction(db, () => prepare(clock()));
  if (result.view) return result.view;
  const { request, session, publicCommand } = result;
  const chapter = services.curriculum.chapters.find(c => c.chapterId === session.chapterId);
  if (!chapter) throw Error('CONTENT_UNAVAILABLE');
  let delivered: InstructionView | undefined;
  await services.learning.handleInstructionTeaching(owner, index, services.teacher, sessionId, request,
    { purpose: 'explain', objectiveId: request.objective, scope: result.scope, guided: result.guided,
      studentMessage: command.kind === 'doubt' || command.kind === 'reply' ? command.text : 'Please explain this objective.' },
    { subjectId: chapter.subjectId, learning: { lastAnswer: 'unknown', hintsUsed: result.depth, difficulty: 1 },
      assessment: { protected: false }, assetCandidates: [], activityCandidates: [] }, signal, {
      command: publicCommand,
      authorize(now) {
        const e = { ...env(now), publicCommand };
        const current = snapshot(e);
        if (lookupCommand(e, ledger, request) === 'completed') return;
        if (current.state?.revision !== revision || current.state.step_id !== step) throw Error('Stale instructional step');
        if (!current.available(requestId).includes(request.kind)) throw Error('BUSY');
        // A failed competing reservation can change the remaining budget between transactions.
        publicCommand.controls = current.after(request);
      },
      project(now) { delivered = committed(env(now), requestId); },
    });
  return delivered ?? writeTransaction(db, () => committed(env(clock()), requestId));
}
