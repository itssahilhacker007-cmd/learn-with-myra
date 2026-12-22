import type { StudentDatabase } from '../storage/sqlite';
import type { CurriculumIndex } from '../curriculum/index';
import type { AuthorizedLearnerContext } from '../storage/identity';
import { requireActiveCurriculumSession } from '../storage/questionRepo';
import { assessmentProtectionSnapshot } from '../storage/assessmentProtection';
import { stillEligible } from './correction';
import { resolveMaterial } from './relationships';
import { materialSeal, pinnedQuestion, contentSeal } from './exposureRepo';
import type { AidSource } from './provenance';
import type { Material } from './types';
import type { ObjectiveId, QuestionId, TeachingResponse } from '../../shared/education/contracts.v1';
import { isTeachingResponse } from '../storage/learningService';

export type Stage = 'guide'|'assist'|'explain'|'reinforce'|'detour'|'check'|'complete';
export type Locator = { kind:'material'; id:Material['id']; seal:string; correctiveV1?:string; aidV1?:string[] } | {kind:'teaching';turnId:string}
  | {kind:'issue';issueId:string;source?:AidSource} | {kind:'neutral'};
export interface StoredInstruction {
  learner_id:string; session_id:string; target_objective:ObjectiveId; revision:number; step_id:string;
  current_request:string; stage:Stage; assistance_depth:number; detour_relation:string|null;
  support_objective:ObjectiveId|null; support_concept:string|null; outstanding_issue:string|null;
  last_consumed_sequence:number|null;
}
export const uuidPattern = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;
export function currentInstruction(db:StudentDatabase, owner:AuthorizedLearnerContext, index:CurriculumIndex,
  sessionId:string, now:number): StoredInstruction | undefined {
  const session = requireActiveCurriculumSession(db,owner,sessionId,index,now);
  const state = db.prepare('SELECT * FROM instruction_sessions WHERE learner_id=? AND session_id=?')
    .get(session.learnerId,sessionId) as unknown as StoredInstruction | undefined;
  if (!state) return undefined;
  const command = db.prepare('SELECT result_revision,result_step,state FROM instruction_commands WHERE learner_id=? AND session_id=? AND request_id=?')
    .get(session.learnerId,sessionId,state.current_request);
  if (command?.state !== 'completed' || command.result_revision !== state.revision || command.result_step !== state.step_id
    || !state.step_id.startsWith('step:') || !uuidPattern.test(state.step_id.slice(5))
    || !uuidPattern.test(state.current_request) || !Number.isInteger(state.revision) || state.revision<1 || state.revision>128
    || !index.objectivesFor(session.topicId).some(o => o.objectiveId===state.target_objective)
    || (session.objectiveId && session.objectiveId!==state.target_objective)) throw Error('Invalid stored instructional state');
  if (state.stage==='detour' && !index.instruction()?.relations.some(r => r.id===state.detour_relation
    && ['supports','prerequisite'].includes(r.kind) && r.source.objectiveId===state.target_objective
    && r.destination.objectiveId===state.support_objective && (r.destination.conceptId??null)===state.support_concept
    && (!session.objectiveId || session.objectiveId===r.destination.objectiveId))) throw Error('Invalid stored support');
  return state;
}

export function recoverResult(db:StudentDatabase, owner:AuthorizedLearnerContext,index:CurriculumIndex,
  sessionId:string,requestId:string,now:number) {
  const session=requireActiveCurriculumSession(db,owner,sessionId,index,now);
  const row=db.prepare("SELECT * FROM instruction_commands WHERE learner_id=? AND session_id=? AND request_id=? AND state='completed'")
    .get(session.learnerId,sessionId,requestId);
  if (!row) throw Error('Instruction result unavailable');
  const locator=JSON.parse(String(row.result_descriptor)) as Locator;
  const protection=assessmentProtectionSnapshot(db,owner,now);
  const notice=(reason:string)=>({kind:'notice' as const,reason});
  if (locator.kind==='issue' && row.delivery_class==='exact_issue') {
    const issue=db.prepare(`SELECT q.*,c.definition_digest FROM instruction_checks c JOIN question_issues q USING(learner_id,session_id,issue_id)
      WHERE c.learner_id=? AND c.session_id=? AND c.issue_id=? AND c.issued_request=?`).get(session.learnerId,sessionId,locator.issueId,requestId);
    if (!issue || issue.curriculum_digest!==index.digest) return notice('content_unavailable');
    if (protection.activeIds.some(id=>id!=='issue:'+locator.issueId)) return notice('protected_hold');
    let q;
    try { q=pinnedQuestion(index,issue.question_id as QuestionId); }
    catch { return notice('content_unavailable'); }
    if (issue.definition_digest!==contentSeal('question',q) || issue.objective_id!==q.objectiveId
      || issue.assessment_rule_version!==q.ruleVersion) return notice('content_unavailable');
    if (issue.state==='answered') return notice('assessment_recorded');
    if (issue.state!=='issued' || Number(issue.expires_at_ms)<=now) return notice('issue_expired');
    if (row.delivery_epoch!==protection.epoch) return notice('protected_hold');
    const preferred=session.requestedLanguage==='mr'?'mr':'en';
    const delivery=q.publicByLanguage[preferred]??q.publicByLanguage[preferred==='mr'?'en':'mr'];
    if (!delivery) return notice('content_unavailable');
    return {kind:'issue' as const,question:{...delivery,questionIssueId:locator.issueId}};
  }
  if (row.delivery_class==='neutral' && locator.kind==='neutral') return notice(row.kind==='finish' || row.result_revision===128?'complete':'assessment_recorded');
  if (row.delivery_class!=='unrestricted' || row.delivery_epoch!==protection.epoch || protection.activeIds.length) return notice('protected_hold');
  if (locator.kind==='material') {
    const m=index.instruction()?.materials.find(x=>x.id===locator.id);
    if (!m || (m.misconception && !stillEligible({db,owner,index,sessionId,now},m,locator.correctiveV1))) {
      return notice('content_unavailable');
    }
    try { if (materialSeal(index,m)!==locator.seal) return notice('content_unavailable'); }
    catch { return notice('content_unavailable'); }
    return {kind:'material' as const, material:resolveMaterial(db,owner,index,sessionId,m.scope.objectiveId,m.id,now,true)};
  }
  if (locator.kind==='teaching') {
    const ledger=db.prepare(`SELECT * FROM idempotency_ledger WHERE learner_id=? AND resource_id=? AND operation='teaching_message'
      AND client_request_id=? AND state='completed' AND teaching_unrestricted=1 AND teaching_epoch=?`)
      .get(session.learnerId,sessionId,row.teaching_key,protection.epoch);
    if (!ledger || Number(ledger.expires_at_ms)<=now) return notice('result_expired');
    const response:TeachingResponse=JSON.parse(String(ledger.response_json));
    if (!isTeachingResponse(response) || response.turnId!==locator.turnId || response.sessionId!==sessionId) throw Error('Invalid teaching locator');
    return {kind:'teaching' as const,response};
  }
  throw Error('Invalid instructional locator');
}

export function recoverInstruction(db:StudentDatabase, owner:AuthorizedLearnerContext,index:CurriculumIndex,
  sessionId:string,now:number) {
  db.execTrusted('BEGIN');
  try {
    const state=currentInstruction(db,owner,index,sessionId,now);
    const result=state ? {revision:state.revision,stepId:state.step_id,
      display:recoverResult(db,owner,index,sessionId,state.current_request,now)} :
      {revision:0,stepId:null,display:{kind:'uninitialized'}};
    db.execTrusted('COMMIT');
    return result;
  } catch(error) {db.execTrusted('ROLLBACK');throw error;}
}
