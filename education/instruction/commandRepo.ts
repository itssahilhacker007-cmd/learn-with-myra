import { createHmac, randomUUID } from 'node:crypto';
import { canonicalPayload, type LedgerConfig } from '../storage/idempotencyRepo';
import type { CurriculumIndex } from '../curriculum/index';
import type { StudentDatabase } from '../storage/sqlite';
import type { AuthorizedLearnerContext } from '../storage/identity';
import type { ObjectiveId, QuestionId } from '../../shared/education/contracts.v1';
import { assessmentProtectionSnapshot } from '../storage/assessmentProtection';
import { instructionalSession } from './scope';
import { correctionPolicy } from './correction';
import { readObjectiveEvidenceSnapshot } from './evidence';
import { currentInstruction, recoverResult, uuidPattern, type Locator, type Stage } from './stateRepo';
import { contentSeal, materialSeal, pinnedQuestion } from './exposureRepo';

export interface InstructionRequest {
  requestId:string; revision:number; step:string|null; objective:ObjectiveId;
  kind:'start'|'reply'|'doubt'|'help'|'explain'|'continue'|'check'|'return'|'finish';
}
export interface Lease {
  learner:string; session:string; request:InstructionRequest; token:string; teachingKey:string|null;
  dependencies:string; epoch:number;
}
export interface PublicCommand {
  payload: import('../../shared/education/instruction.v1').InstructionCommand;
  controls: (next: NextStep) => import('../../shared/education/instruction.v1').InstructionControl[];
}
export interface Environment {
  publicCommand?: PublicCommand;
  db:StudentDatabase; owner:AuthorizedLearnerContext; index:CurriculumIndex; sessionId:string; now:number;
}
function mac(secret:Uint8Array,domain:string,values:unknown[]) {
  if (secret.byteLength<32) throw Error('Missing instruction key');
  return createHmac('sha256',secret).update(canonicalPayload([domain,...values])).digest('hex');
}
function dependencies(e:Environment, request:InstructionRequest, learner:string, selection?:unknown) {
  const {db,owner,index,sessionId,now}=e;
  const objectives=new Set([request.objective]);
  let selectedSeal: string | null = null;
  // Only the synchronous backend action selects an external definition.
  if (selection && typeof selection==='object' && 'type' in selection) {
    if ((selection.type==='material' || selection.type==='consume') && 'material' in selection && selection.material) {
      const material=index.instruction()?.materials.find(m=>m.id===selection.material);
      if (!material) throw Error('Material unavailable');
      objectives.add(material.scope.objectiveId);
      selectedSeal=materialSeal(index,material);
    } else if (selection.type==='issue' && 'question' in selection) {
      selectedSeal=contentSeal('question',pinnedQuestion(index,selection.question as QuestionId));
    }
  }
  const scopes=Array.from(objectives, objective=>{
    const snapshot=readObjectiveEvidenceSnapshot(db,owner,index,sessionId,objective,now);
    const exposures=db.prepare(`SELECT objective_key,family_key FROM instruction_exposures WHERE learner_id=? AND
      ((objective_key=? AND digest_key=?) OR objective_key='*') ORDER BY objective_key,family_key`).all(learner,objective,index.digest);
    return {snapshot,exposures};
  });
  const rotation = db.prepare(`SELECT json_extract(result_descriptor,'$.id') AS id,
    json_extract(result_descriptor,'$.seal') AS seal FROM instruction_commands
    WHERE learner_id=? AND session_id=? AND state='completed' AND json_extract(result_descriptor,'$.kind')='material'
    ORDER BY result_revision DESC LIMIT 3`).all(learner,sessionId);
  return contentSeal('dependencies',[correctionPolicy,rotation,learner,sessionId,index.packageId,index.contentVersion,index.digest,index.publicationId,
    request.revision,request.step,scopes,selectedSeal,assessmentProtectionSnapshot(db,owner,now)]);
}
function checkStep(e:Environment,r:InstructionRequest) {
  const state=currentInstruction(e.db,e.owner,e.index,e.sessionId,e.now);
  if ((state?.revision??0)!==r.revision || (state?.step_id??null)!==r.step || state?.stage==='complete'
    || (state && state.target_objective!==r.objective) || (r.revision===127 && !['finish','continue'].includes(r.kind))) throw Error('Stale instructional step');
  return state;
}
function commandMac(e: Environment, config: LedgerConfig, request: InstructionRequest, payload: unknown) {
  const requestId = request.requestId.toLowerCase();
  return mac(config.secret, 'instruction-command-v1', [e.owner.learnerId, e.sessionId, requestId,
    { ...request, requestId }, e.publicCommand?.payload ?? payload]);
}

/** Public retries are identified by the original client command, independently of action selection. */
export function lookupCommand(e: Environment, config: LedgerConfig, request: InstructionRequest) {
  if (!e.db.isTransaction || !e.publicCommand) throw Error('Missing instructional command context');
  const row = e.db.prepare(`SELECT payload_mac, expires_ms, state, failure_code, lease_until_ms
    FROM instruction_commands WHERE learner_id=? AND session_id=? AND request_id=?`)
    .get(e.owner.learnerId, e.sessionId, request.requestId.toLowerCase());
  if (!row) return;
  if (row.payload_mac !== commandMac(e, config, request, null) || Number(row.expires_ms) <= e.now) {
    throw Error('Instruction request conflict');
  }
  if (row.state === 'failed') throw Error(String(row.failure_code));
  if (row.state === 'pending' && Number(row.lease_until_ms) > e.now) throw Error('BUSY');
  return row.state;
}

export function reserveCommand(e:Environment, config:LedgerConfig, r:InstructionRequest,
  payload:unknown, generated:boolean, policySeal:string|null=null) {
  const {db,owner,index,sessionId,now}=e;
  if (!db.isTransaction || !uuidPattern.test(r.requestId) || !Number.isInteger(r.revision)
    || r.revision<0 || r.revision>127 || (r.kind==='start')!==(r.revision===0)
    || (r.revision===0?r.step!==null:(!r.step?.startsWith('step:')||!uuidPattern.test(r.step.slice(5))))) throw Error('Invalid instruction request');
  const session=instructionalSession(db,owner,index,sessionId,r.objective,now);
  const learner=session.learnerId, id=r.requestId.toLowerCase();
  const key=[learner,sessionId,id];
  const payloadMac=commandMac(e,config,r,payload);
  const existing=db.prepare('SELECT * FROM instruction_commands WHERE learner_id=? AND session_id=? AND request_id=?').get(...key);
  if (existing) {
    if (existing.payload_mac!==payloadMac || Number(existing.expires_ms)<=now) throw Error('Instruction request conflict');
    if (existing.state==='failed') throw Error(String(existing.failure_code));
    if (existing.state==='completed') return {kind:'replay' as const,display:recoverResult(db,owner,index,sessionId,id,now)};
    if (Number(existing.lease_until_ms)>now) throw Error('BUSY');
  }
  checkStep(e,r);
  const protection=assessmentProtectionSnapshot(db,owner,now);
  if (protection.activeIds.length) {
    const issue = r.kind==='check' && db.prepare("SELECT issue_id FROM question_issues WHERE learner_id=? AND session_id=? AND state='issued' AND expires_at_ms>?")
      .get(learner,sessionId,now);
    if (!issue || protection.activeIds.length!==1 || protection.activeIds[0]!=='issue:'+issue.issue_id) throw Error('BUSY');
  }
  const deps=mac(config.secret,'instruction-dependencies-v1',[dependencies(e,r,learner,generated ? undefined : payload),policySeal]);
  const token=randomUUID();
  const teachingKey=existing ? existing.teaching_key as string|null : generated ? 'instr:'+randomUUID() : null;
  const expiry=existing?Number(existing.expires_ms):now+60000;
  const until=Math.min(expiry,session.expiresAtMs,now+Math.min(config.leaseMs,30000));
  if (existing) {
    if (existing.dependencies_mac!==deps || existing.base_epoch!==protection.epoch || Boolean(teachingKey)!==generated) throw Error('Instruction dependencies changed');
    const row=db.prepare(`UPDATE instruction_commands SET lease_token=?,lease_until_ms=? WHERE learner_id=? AND session_id=?
      AND request_id=? AND state='pending' AND lease_token=? AND lease_until_ms<=? AND expires_ms>?`).run(token,until,...key,existing.lease_token,now,now);
    if (row.changes!==1) throw Error('Stale instruction lease');
  } else {
    const abandoned=db.prepare("SELECT * FROM instruction_commands WHERE learner_id=? AND session_id=? AND state='pending'").get(learner,sessionId);
    if (abandoned) {
      if (Number(abandoned.expires_ms)>now) throw Error('BUSY');
      const expired=db.prepare(`UPDATE instruction_commands SET state='failed',lease_token=NULL,lease_until_ms=NULL,terminal_ms=?,
        failure_status=504,failure_code='TIMEOUT' WHERE learner_id=? AND session_id=? AND request_id=? AND state='pending' AND expires_ms<=?`)
        .run(now,learner,sessionId,abandoned.request_id,now);
      if (expired.changes!==1) throw Error('Stale instruction lease');
      if (abandoned.teaching_key) db.prepare(`UPDATE idempotency_ledger SET state='failed',lease_token=NULL,lease_until_ms=NULL,
        response_status=504,response_json=?,updated_at_ms=? WHERE learner_id=? AND resource_id=? AND operation='teaching_message'
        AND client_request_id=? AND state='pending' AND expires_at_ms<=?`).run(JSON.stringify({error:{code:'TIMEOUT',message:'Request expired.'}}),
          now,learner,sessionId,abandoned.teaching_key,now);
    }
    if (Number(db.prepare('SELECT count(*) AS n FROM instruction_commands WHERE learner_id=? AND session_id=?').get(learner,sessionId)!.n)>=256) throw Error('BUSY');
    db.prepare(`INSERT INTO instruction_commands(learner_id,session_id,request_id,payload_mac,expected_revision,expected_step,kind,state,
      created_ms,expires_ms,lease_token,lease_until_ms,base_epoch,dependencies_mac,teaching_key) VALUES(?,?,?,?,?,?,?,'pending',?,?,?,?,?,?,?)`)
      .run(...key,payloadMac,r.revision,r.step,r.kind,now,expiry,token,until,protection.epoch,deps,teachingKey);
  }
  return {kind:'reserved' as const,lease:{learner,session:sessionId,request:{...r,requestId:id},token,teachingKey,dependencies:deps,epoch:protection.epoch} satisfies Lease};
}
export function revalidateLease(e:Environment,config:LedgerConfig,l:Lease,policySeal:string|null=null) {
  const session=instructionalSession(e.db,e.owner,e.index,e.sessionId,l.request.objective,e.now);
  if (!e.db.isTransaction || session.learnerId!==l.learner || session.sessionId!==l.session
    || mac(config.secret,'instruction-dependencies-v1',[dependencies(e,l.request,l.learner),policySeal])!==l.dependencies) throw Error('Instruction dependencies changed');
  return checkStep(e,l.request);
}
export function failLease(e:Environment,l:Lease,cancelled:boolean,code='SERVICE_UNAVAILABLE') {
  const s=instructionalSession(e.db,e.owner,e.index,e.sessionId,l.request.objective,e.now);
  if (!e.db.isTransaction || s.learnerId!==l.learner || e.sessionId!==l.session) throw Error('Invalid lease owner');
  const row=e.db.prepare(`UPDATE instruction_commands SET state='failed',lease_token=NULL,lease_until_ms=NULL,
    terminal_ms=?,failure_status=?,failure_code=? WHERE learner_id=? AND session_id=? AND request_id=?
    AND state='pending' AND lease_token=? AND lease_until_ms>? AND expires_ms>?`)
    .run(e.now,cancelled ? 504 : ['BUSY','IDEMPOTENCY_CONFLICT','SESSION_NOT_ACTIVE'].includes(code) ? 409 : 503,cancelled?'TIMEOUT':code,l.learner,l.session,l.request.requestId,l.token,e.now,e.now);
  if (row.changes!==1) throw Error('Stale instruction lease');
}
export interface NextStep {
  stage:Stage; locator:Locator; depth?:number; issue?:string; sequence?:number;
  support?:{relation:string;objective:ObjectiveId;concept:string|null};
}
export function advance(e:Environment,l:Lease,next:NextStep) {
  const r=l.request, step='step:'+randomUUID();
  if (!e.db.isTransaction || !Number.isSafeInteger(e.now)) throw Error('Invalid instruction finalization');
  const state=checkStep(e,r);
  if (l.learner!==e.owner.learnerId || l.session!==e.sessionId) throw Error('Invalid lease ownership');
  const delivery=next.locator.kind==='issue'?'exact_issue':next.locator.kind==='neutral'?'neutral':'unrestricted';
  const protection=assessmentProtectionSnapshot(e.db,e.owner,e.now);
  if (delivery==='unrestricted' && (protection.epoch!==l.epoch || protection.activeIds.length)) throw Error('Instruction protection changed');
  const epoch=protection.epoch;
  // Save only projection metadata. The existing sealed locator still governs delivery.
  const descriptor = e.publicCommand ? { ...next.locator,
    controls: e.publicCommand.controls(next),
    progressRevision: e.db.prepare('SELECT revision FROM learner_revisions WHERE learner_id=?').get(l.learner)!.revision,
  } : next.locator;
  const row=e.db.prepare(`UPDATE instruction_commands SET state='completed',lease_token=NULL,lease_until_ms=NULL,
    terminal_ms=?,result_revision=?,result_step=?,delivery_epoch=?,delivery_class=?,result_descriptor=?
    WHERE learner_id=? AND session_id=? AND request_id=? AND state='pending' AND lease_token=? AND lease_until_ms>? AND expires_ms>?`)
    .run(e.now,r.revision+1,step,epoch,delivery,JSON.stringify(descriptor),l.learner,l.session,r.requestId,l.token,e.now,e.now);
  if(row.changes!==1) throw Error('Stale instruction lease');
  const values=[next.stage,r.revision+1,step,r.requestId,next.depth??0,next.support?.relation??null,next.support?.objective??null,
    next.support?.concept??null,next.issue??null,next.sequence??state?.last_consumed_sequence??null,e.now];
  if (!state) e.db.prepare(`INSERT INTO instruction_sessions(learner_id,session_id,target_objective,stage,revision,step_id,current_request,
    assistance_depth,detour_relation,support_objective,support_concept,outstanding_issue,last_consumed_sequence,updated_ms)
    VALUES(?,?,?,?,?,?,?,?,?,?,?,?,?,?)`).run(l.learner,l.session,r.objective,...values);
  else {
    const update=e.db.prepare(`UPDATE instruction_sessions SET stage=?,revision=?,step_id=?,current_request=?,assistance_depth=?,detour_relation=?,
      support_objective=?,support_concept=?,outstanding_issue=?,last_consumed_sequence=?,updated_ms=? WHERE learner_id=? AND session_id=? AND revision=? AND step_id=?`)
      .run(...values,l.learner,l.session,r.revision,r.step);
    if (update.changes!==1) throw Error('Stale instructional step');
  }
}
