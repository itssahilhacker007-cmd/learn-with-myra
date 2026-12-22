import type { AssessmentDefinition } from '../assessment/types';
import type { CurriculumIndex } from '../curriculum/index';
import type { StudentDatabase } from '../storage/sqlite';
import { QuestionCatalog, getOrIssueQuestionInTransaction } from '../storage/questionRepo';
import { writeTransaction } from '../storage/transaction';
import type { LedgerConfig } from '../storage/idempotencyRepo';
import type { QuestionId } from '../../shared/education/contracts.v1';
import { contentSeal, materialSeal, pinnedQuestion, recordExposure } from './exposureRepo';
import { reserveCommand, advance, type InstructionRequest, type Environment } from './commandRepo';
import { aidPins, beforeCheck } from './provenance';
import { canExplain } from './guidance';
import { correction } from './correction';
import { currentInstruction, recoverResult } from './stateRepo';
import { resolveRelations, resolveMaterial } from './relationships';
import type { Material, Relation } from './types';

export function verifyCheckDefinition(db:StudentDatabase,learner:string,session:string,issue:string,
  index:CurriculumIndex,definition:AssessmentDefinition) {
  if (!db.isTransaction) throw Error('Check validation needs authoritative transaction');
  const row=db.prepare(`SELECT q.assessment_definition_seal,c.definition_digest FROM question_issues q
    LEFT JOIN instruction_checks c USING(learner_id,session_id,issue_id)
    WHERE q.learner_id=? AND q.session_id=? AND q.issue_id=?`).get(learner,session,issue);
  if (!row) throw Error('Missing assessment issue');
  const seal = contentSeal('question', definition);
  const check = row.definition_digest;
  const ordinary = row.assessment_definition_seal;
  if ((ordinary !== null && ordinary !== seal) || (check !== null && check !== seal)
    || ((check !== null || (ordinary !== null && index.instructionalCatalogs()?.assessment))
      && seal !== contentSeal('question',pinnedQuestion(index,definition.questionId)))) {
    throw Error('Instruction assessment definition changed');
  }
  return check ?? ordinary;
}

export type Action =
  | {type:'material';material:Material['id'];alternate:boolean;relation?:Relation['id']}
  | {type:'issue';question:QuestionId}
  | {type:'consume'; material?:Material['id']} | {type:'finish'};

/** Synchronous closed backend operations. P3 selects a reviewed action; no caller supplies a seal, result or grade. */
export function applyInstruction(e:Environment,config:LedgerConfig,r:InstructionRequest,action:Action) {
  return writeTransaction(e.db, () => applyInTransaction(e,config,r,action));
}

export function applyInTransaction(e:Environment,config:LedgerConfig,r:InstructionRequest,action:Action) {
  const {db,owner,index,sessionId,now}=e;
  if (!db.isTransaction) throw Error('Instruction transaction required');
  if ((action.type==='issue' && r.kind!=='check') || (action.type==='consume' && r.kind!=='continue')
    || (action.type==='finish' && r.kind!=='finish')
    || (action.type==='material' && !['start','continue','help','return','explain','reply','doubt'].includes(r.kind))) throw Error('Invalid instruction action');
    const cmd=reserveCommand(e,config,r,action,false);
    if (cmd.kind==='replay') return cmd.display;
    const l=cmd.lease;
    const state=currentInstruction(db,owner,index,sessionId,now);
    if (state?.outstanding_issue && action.type!=='consume') {
      const issue=db.prepare('SELECT state,expires_at_ms FROM question_issues WHERE learner_id=? AND session_id=? AND issue_id=?')
        .get(l.learner,sessionId,state.outstanding_issue);
      const expired=issue && (issue.state==='expired' || (issue.state==='issued' && Number(issue.expires_at_ms)<=now));
      if (!expired || !['continue','finish'].includes(r.kind)) throw Error('Outstanding instruction check');
    }
    if (action.type==='material') {
      const m=index.instruction()?.materials.find(x=>x.id===action.material);
      if (!m) throw Error('Material unavailable');
      let support=state?.stage==='detour' && r.kind!=='return'
        ? {relation:state.detour_relation!,objective:state.support_objective!,concept:state.support_concept} : undefined;
      if (action.relation) {
        if (support || state?.stage==='detour') throw Error('Recursive support unavailable');
        const relation=index.instruction()?.relations.find(x=>x.id===action.relation);
        if (!relation || !['supports','prerequisite'].includes(relation.kind)
          || !resolveRelations(db,owner,index,sessionId,r.objective,relation.source.conceptId,relation.kind,now).some(x=>x.id===relation.id))
          throw Error('Unauthorized support relation');
        support={relation:relation.id,objective:relation.destination.objectiveId,concept:relation.destination.conceptId??null};
      }
      if ((r.kind==='return' && state?.stage!=='detour') || m.scope.objectiveId!==(support?.objective??r.objective)
        || (support?.concept && m.scope.conceptId!==support.concept)
        || !resolveMaterial(db,owner,index,sessionId,m.scope.objectiveId,m.id,now,action.alternate)) throw Error('Material out of scope');
      const selected = m.misconception ? correction(e,r.objective) : undefined;
      if (m.misconception && (support || state?.stage==='detour' || selected?.material.id!==m.id
        || !['start','continue','explain'].includes(r.kind) || (r.kind==='explain' && !canExplain(e,r.revision)))) {
        throw Error('Unauthorized correction');
      }
      let depth = state?.assistance_depth ?? 0;
      if (action.relation || r.kind === 'return') depth = 0;
      else if (r.kind === 'help') depth = Math.min(3, depth + 1);
      advance(e,l,{stage:support?'detour':r.kind==='help'?'assist':'guide',support,depth,
        locator:{kind:'material',id:m.id,seal:materialSeal(index,m),aidV1:aidPins(index,m),correctiveV1:selected?.proof}});
      recordExposure(db,l.learner,m.scope.objectiveId,index.digest,m.exposure,now);
    } else if (action.type==='issue') {
      if (state?.stage==='detour') throw Error('Return before issuing an assessment');
      const def=pinnedQuestion(index,action.question);
      const alignment=index.instruction()?.alignments.find(a=>a.questionId===action.question && a.scope.objectiveId===r.objective);
      if (!alignment || alignment.ruleVersion!==def.ruleVersion || def.objectiveId!==r.objective) throw Error('Unaligned instruction question');
      const lang=db.prepare('SELECT requested_language FROM learning_sessions WHERE learner_id=? AND session_id=?').get(l.learner,sessionId)!.requested_language;
      const preferred=lang==='mr'?'mr':'en';
      const delivery=def.publicByLanguage[preferred]??def.publicByLanguage[preferred==='mr'?'en':'mr'];
      if (!delivery) throw Error('Unavailable question language');
      const catalog=new QuestionCatalog(index,[{delivery,assessmentRuleVersion:def.ruleVersion,subjectId:def.subjectId}]);
      const provenance=beforeCheck(e,alignment);
      const issued=getOrIssueQuestionInTransaction(db,owner,catalog,sessionId,r.objective,def.ruleVersion,now,900000);
      db.prepare(`INSERT INTO instruction_checks(learner_id,session_id,issue_id,issued_request,definition_digest,origin_at_issue,issued_ms)
        VALUES(?,?,?,?,?,?,?)`).run(l.learner,sessionId,issued.questionIssueId,l.request.requestId,contentSeal('question',def),provenance.origin,now);
      advance(e,l,{stage:'check',issue:issued.questionIssueId,locator:{kind:'issue',issueId:issued.questionIssueId,source:provenance.source}});
    } else if (action.type==='consume') {
      const row=db.prepare(`SELECT a.attempt_id,o.sequence,q.question_id,q.assessment_rule_version,c.definition_digest
        FROM instruction_checks c JOIN question_issues q USING(learner_id,session_id,issue_id)
        JOIN assessment_attempts a USING(learner_id,session_id,issue_id) JOIN assessment_attempt_order o ON o.attempt_id=a.attempt_id
        WHERE c.learner_id=? AND c.session_id=? AND c.issue_id=? AND c.consumed_request IS NULL AND q.state='answered'
        AND q.objective_id=? AND q.curriculum_digest=? AND a.assessment_rule_version=q.assessment_rule_version`)
        .get(l.learner,sessionId,state?.outstanding_issue??null,r.objective,index.digest);
      if (!row) throw Error('No committed assessment to consume');
      const def=pinnedQuestion(index,row.question_id as QuestionId);
      if (def.ruleVersion!==row.assessment_rule_version || contentSeal('question',def)!==row.definition_digest) throw Error('Changed assessment definition');
      const change=db.prepare(`UPDATE instruction_checks SET consumed_request=?,attempt_id=?,attempt_sequence=?,final_origin=
        CASE WHEN origin_at_issue='known_assisted' THEN 'known_assisted' ELSE 'legacy_independence_unknown' END
        WHERE learner_id=? AND session_id=? AND issue_id=? AND consumed_request IS NULL`)
        .run(l.request.requestId,row.attempt_id,row.sequence,l.learner,sessionId,state!.outstanding_issue);
      if(change.changes!==1) throw Error('Assessment already consumed');
      if (action.material && r.revision < 127) {
        const material = index.instruction()?.materials.find(m => m.id === action.material && m.scope.objectiveId === r.objective);
        if (!material || !resolveMaterial(db, owner, index, sessionId, r.objective, material.id, now, true)) {
          throw Error('Material unavailable');
        }
        const selected = material.misconception ? correction(e,r.objective,{issue:state!.outstanding_issue!,
          attempt:String(row.attempt_id),sequence:Number(row.sequence)}) : undefined;
        if (material.misconception && selected?.material.id!==material.id) throw Error('Unauthorized correction');
        advance(e,l,{stage:'reinforce',sequence:Number(row.sequence),
          locator:{kind:'material',id:material.id,seal:materialSeal(index,material),aidV1:aidPins(index,material),correctiveV1:selected?.proof}});
        recordExposure(db,l.learner,r.objective,index.digest,material.exposure,now);
      } else advance(e,l,{stage:r.revision===127?'complete':'reinforce',sequence:Number(row.sequence),locator:{kind:'neutral'}});
    } else advance(e,l,{stage:'complete',locator:{kind:'neutral'}});
    return recoverResult(db,owner,index,sessionId,l.request.requestId,now);
}
