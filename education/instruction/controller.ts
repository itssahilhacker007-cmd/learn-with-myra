import type { ObjectiveId } from '../../shared/education/contracts.v1';
import type { InstructionControl, InstructionView, PostInstructionRequest } from '../../shared/education/instruction.v1';
import type { EducationApiServices } from '../api/types';
import { assessmentProtectionSnapshot } from '../storage/assessmentProtection';
import { requireActiveCurriculumSession } from '../storage/questionRepo';
import { writeTransaction } from '../storage/transaction';
import { applyInTransaction, type Action } from './checkRepo';
import { lookupCommand, type Environment, type InstructionRequest, type NextStep } from './commandRepo';
import { readObjectiveEvidence, type PlanningSignal } from './evidence';
import { resolveRelations } from './relationships';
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
  const materials = (catalog?.materials ?? []).filter(m => !m.misconception && m.scope.topicId === session.topicId)
    .sort((a, b) => Number(b.language === session.requestedLanguage) - Number(a.language === session.requestedLanguage)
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
  function detour(objective: ObjectiveId) {
    const relations = (catalog?.relations ?? []).filter(r => r.source.objectiveId === objective
      && (r.kind === 'prerequisite' || r.kind === 'supports') && r.destination.topicId === session.topicId
      && r.returnObjectiveId === objective).sort((a,b) => a.id < b.id ? -1 : a.id > b.id ? 1 : 0);
    for (const relation of relations) {
      if (!resolveRelations(db, owner, index, sessionId, objective, relation.source.conceptId,
        relation.kind, now).some(r => r.id === relation.id)) continue;
      const material = select(relation.destination.objectiveId, priorities.unknown, relation.destination.conceptId);
      if (material) return { type: 'material' as const, alternate: true, material: material.id, relation: relation.id };
    }
  }
  function question(objective: ObjectiveId) {
    const aligned = (catalog?.alignments ?? []).filter(a => a.scope.objectiveId === objective
      && a.scope.topicId === session.topicId);
    const rows = db.prepare(`SELECT question_id, count(*) AS uses FROM question_issues
      WHERE learner_id=? AND session_id=? GROUP BY question_id`).all(owner.learnerId, sessionId);
    const counts = new Map(rows.map(row => [row.question_id, Number(row.uses)]));
    return aligned.sort((a,b) => (counts.get(a.questionId) ?? 0) - (counts.get(b.questionId) ?? 0)
      || a.difficulty - b.difficulty || (a.questionId < b.questionId ? -1 : 1))[0]?.questionId;
  }

  function controls(target: ObjectiveId, revision: number, depth: number, support: NextStep['support'],
    slots: number): InstructionControl[] {
    if (slots <= 0 || revision >= 128) return [];
    if (revision === 127 || slots === 1) return ['finish'];
    const objective = support?.objective ?? target;
    const concept = support?.concept;
    const allowed: InstructionControl[] = [];
    if (select(objective, ['example','reinforcement','guide','diagnostic'], concept)) allowed.push('reply','continue');
    if (!support || select(objective, explanations, concept)) allowed.push('doubt','explain');
    if (depth < 3 && (select(objective, [helpLevels[depth]], concept) || (!support && revision < 126 && slots > 2 && detour(target)))) {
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
    if (!state) return materials.some(m => (!session.objectiveId || m.scope.objectiveId === session.objectiveId)
      && priorities.unknown.includes(m.purpose)) ? ['start'] : [];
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
      return state.support_objective ? ['return', 'finish'] : ['continue', 'finish'];
    }
    return controls(state.target_objective, state.revision, state.assistance_depth, state.support_objective
      ? { objective: state.support_objective, relation: state.detour_relation!, concept: state.support_concept } : undefined, slots);
  }

  function selectAction(r: InstructionRequest): Action | 'generate' {
    const target = r.objective;
    const objective = state?.support_objective ?? target;
    const concept = state?.support_concept;
    if (r.kind === 'finish') return { type: 'finish' };
    if (r.kind === 'check') return { type: 'issue', question: question(target)! };
    if (state?.outstanding_issue && r.kind === 'continue') {
      const issue = db.prepare('SELECT state FROM question_issues WHERE learner_id=? AND session_id=? AND issue_id=?')
        .get(owner.learnerId, sessionId, state.outstanding_issue);
      if (issue?.state === 'answered') return { type: 'consume',
        material: state.revision === 127 ? undefined : guidance(target)?.id };
    }
    let material;
    switch (r.kind) {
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
        if (r.kind === 'explain' || state?.support_objective) material = select(objective, explanations, concept);
        if (!material && !state?.support_objective) return 'generate';
        break;
      case 'reply': material = select(objective, ['example','diagnostic','reinforcement','guide'], concept); break;
      default: material = guidance(objective, concept);
    }
    if (!material) throw Error('CONTENT_UNAVAILABLE');
    return { type: 'material', material: material.id, alternate: true };
  }
  return { session, state, protection, available, selectAction, controls, remaining, pending: budget.pending };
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
    const slots = current.remaining - (current.pending === requestId ? 0 : 1);
    e.publicCommand = { payload: command, controls: next => next.stage === 'complete' || next.stage === 'check'
      ? [] : current.controls(objective, revision + 1, next.depth ?? 0, next.support, slots) };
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
    const action = current.selectAction(request);
    if (action === 'generate') return { request, session, publicCommand: e.publicCommand };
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
    { purpose: 'explain', objectiveId: request.objective, scope: 'in_scope',
      studentMessage: command.kind === 'doubt' ? command.text : 'Please explain this objective.' },
    { subjectId: chapter.subjectId, learning: { lastAnswer: 'unknown', hintsUsed: 0, difficulty: 1 },
      assessment: { protected: false }, assetCandidates: [], activityCandidates: [] }, signal, {
      command: publicCommand,
      authorize(now) {
        const e = { ...env(now), publicCommand };
        const current = snapshot(e);
        if (lookupCommand(e, ledger, request) === 'completed') return;
        if (current.state?.revision !== revision || current.state.step_id !== step) throw Error('Stale instructional step');
        if (!current.available(requestId).includes(request.kind)) throw Error('BUSY');
        // A failed competing reservation can change the remaining budget between transactions.
        const slots = current.remaining - (current.pending === requestId ? 0 : 1);
        publicCommand.controls = next => current.controls(request.objective, revision + 1, next.depth ?? 0, next.support, slots);
      },
      project(now) { delivered = committed(env(now), requestId); },
    });
  return delivered ?? writeTransaction(db, () => committed(env(clock()), requestId));
}
