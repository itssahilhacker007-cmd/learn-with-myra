import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import test from 'node:test';
import { readObjectiveEvidenceSnapshot, readObjectiveEvidence } from '../../education/instruction/evidence';
import type { AssessmentDefinition } from '../../education/assessment/types';
import { AssessmentCatalog } from '../../education/assessment/catalog';
import { AssessmentService } from '../../education/assessment/service';
import { LearningService } from '../../education/storage/learningService';
import { createLearningSession } from '../../education/storage/sessionRepo';
import { getCurrentOwnedIssue } from '../../education/storage/questionRepo';
import type { QuestionId, QuestionIssueId } from '../../shared/education/contracts.v1';
import { syntheticAssessmentDefinitions } from '../../fixtures/education/assessment.synthetic';
import { fictionalAuthorities, fictionalInstructionPackage } from '../../fixtures/education/instruction.synthetic';
import { loadSyntheticPackage } from '../../education/curriculum/ingest';
import { CurriculumIndex } from '../../education/curriculum/index';
import { withSyntheticLearningDatabase, SYNTHETIC_LEDGER } from '../../fixtures/education/learning-services.synthetic';

test('two learners, one reviewed synthetic objective: latest distinct evidence only, deterministic order and no writes', async () =>
  withSyntheticLearningDatabase(({db,learners,index:legacy}) => {
    const index = new CurriculumIndex(loadSyntheticPackage(JSON.stringify(fictionalInstructionPackage()),i => {
      const defs = syntheticAssessmentDefinitions(i);
      return { assessment: AssessmentCatalog.synthetic(i, [...defs, ...variants(defs[0])]) };
    }));
    const objectiveId = 'demo:objective:describe-light', now = 1500;
    const ids = learners.map(l => createLearningSession(db,l.context,index,{subjectId:'demo:subject:science',
      chapterId:'demo:chapter:lamp-globe',topicId:'demo:topic:lamp-globe-model',objectiveId,requestedLanguage:'en'},1000,5000).sessionId);
    const prototype = fictionalAuthorities(index).assessment.get('demo:question:lamp-a');
    const definitions = variants(prototype);
    function variants(base: AssessmentDefinition) {
      return Array.from({length:6},(_,i) => {
        const q = structuredClone(base);
        q.questionId = `demo:question:evidence-${i}`;
        for (const projection of Object.values(q.publicByLanguage)) projection.questionId = q.questionId;
        return q;
      });
    }
    const service = new AssessmentService(db,new LearningService(db,SYNTHETIC_LEDGER,() => now),AssessmentCatalog.synthetic(index,definitions));
    const read = (who: number) => {
      const before = db.prepare('SELECT total_changes() AS n').get()!.n;
      const result = readObjectiveEvidence(db,learners[who].context,index,ids[who],objectiveId,now);
      assert.equal(db.prepare('SELECT total_changes() AS n').get()!.n,before);
      return result;
    };
    function grade(who: number, question: number, correct: boolean) {
      const owner = learners[who].context, session = ids[who], questionId: QuestionId = definitions[question].questionId;
      service.issue(owner,session,questionId,5000);
      const questionIssueId = getCurrentOwnedIssue(db,owner,session,questionId,now).issueId as QuestionIssueId;
      const request = {questionId,questionIssueId,clientRequestId:randomUUID(),answer:{kind:'choice' as const,optionId:correct?'marked-side':'far-side'}};
      const first = service.submit(owner,session,request);
      assert.equal(first.kind,'graded');
      assert.deepEqual(service.submit(owner,session,request),first);
    }
    assert.equal(read(0).signal,'unknown');
    grade(0,0,true);
    assert.equal(read(0).signal,'recent_success');
    grade(1,0,false);
    assert.equal(read(1).signal,'unknown');
    grade(1,1,false);
    const a = read(0), b = read(1);
    assert.equal(a.curriculumDigest,b.curriculumDigest);
    assert.equal(a.ruleVersion,b.ruleVersion);
    assert.equal(a.objectiveId,b.objectiveId);
    assert.deepEqual([a.signal,b.signal,a.outcomes.length,b.outcomes.length],['recent_success','recent_difficulty',1,2]);
    for (const summary of [a,b]) {
      assert.equal(summary.confirmedMisconception,null);
      assert.ok(summary.outcomes.every(o => o.origin === 'legacy_independence_unknown'));
      assert.doesNotMatch(JSON.stringify(summary),/learner:|session:|issue:|marked-side|protectedAnswer|feedback|PRIVATE/i);
    }
    grade(1,0,true);
    assert.equal(read(1).signal,'mixed_evidence');
    assert.deepEqual(read(1).outcomes.map(o => o.correct),[true,false]);
    // Case 18: do not backfill from the sixth result when all five are correct.
    grade(0,0,false);
    for(let i=1;i<6;i++) grade(0,i,true);
    const retained = readObjectiveEvidenceSnapshot(db,learners[0].context,index,ids[0],objectiveId,now).vector;
    assert.equal(retained.length,5);
    assert.ok(retained.every(o=>!o.eligible && o.question!==definitions[0].questionId));
    grade(0,0,false);
    assert.deepEqual(read(0).outcomes.map(o => o.questionId),[0,5,4,3,2].map(i => definitions[i].questionId));
    assert.deepEqual(read(1).outcomes.map(o => o.questionId),[0,1].map(i => definitions[i].questionId));
    assert.throws(() => readObjectiveEvidence(db,learners[1].context,index,ids[0],objectiveId,now));
    assert.throws(() => readObjectiveEvidence(db,learners[0].context,legacy,ids[0],objectiveId,now));
    assert.throws(() => readObjectiveEvidence(db,learners[0].context,index,ids[0],'demo:objective:describe-turning',now));
    assert.throws(() => readObjectiveEvidence(db,learners[0].context,index,ids[0],objectiveId,9000));
    assert.throws(() => db.prepare("UPDATE assessment_attempts SET assessment_rule_version='prior-rule'").run());
    db.execTrusted('DROP TRIGGER evidence_attempt_update; DROP TRIGGER evidence_issue_update');
    // Model older valid rule versions and incompatible digests in this temporary database.
    db.prepare('UPDATE assessment_attempts SET assessment_rule_version=? WHERE learner_id=?').run('prior-rule',learners[1].learnerId);
    assert.equal(read(1).signal,'unknown');
    db.prepare('UPDATE question_issues SET curriculum_digest=? WHERE learner_id=?').run('b'.repeat(64),learners[0].learnerId);
    assert.equal(read(0).signal,'unknown');
  }));
