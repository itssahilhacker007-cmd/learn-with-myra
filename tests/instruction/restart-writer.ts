/** Synthetic writer exits after commit. No teaching response crosses the process boundary. */
import assert from 'node:assert/strict';
import { LearningService } from '../../education/storage/learningService';
import { openStudentDatabase } from '../../education/storage/sqlite';
import { SyntheticIdentityResolver } from '../../education/storage/identity';
import { TurnRegistry } from '../../education/voice/turnRegistry';
import { CurriculumIndex } from '../../education/curriculum/index';
import { loadSyntheticPackage } from '../../education/curriculum/ingest';
import { fictionalAuthorities, fictionalInstructionPackage } from '../../fixtures/education/instruction.synthetic';
import { SYNTHETIC_LEDGER } from '../../fixtures/education/learning-services.synthetic';
import { SYNTHETIC_STORAGE_SECRET } from '../../fixtures/education/storage.synthetic';

const [dir,bindingKey,sessionId,requestId,step]=process.argv.slice(2);
const db=openStudentDatabase({studentDataDir:dir});
try {
  const owner=new SyntheticIdentityResolver(db,{bindingKey,secret:SYNTHETIC_STORAGE_SECRET}).resolve();
  const index=new CurriculumIndex(loadSyntheticPackage(JSON.stringify(fictionalInstructionPackage()),fictionalAuthorities));
  const now=()=>1500;
  const turns=new TurnRegistry(now);
  const service=new LearningService(db,SYNTHETIC_LEDGER,now,turns);
  const objective='demo:objective:describe-light';
  let generated=0;
  await service.handleInstructionTeaching(owner,index,{async teach({backend}){
    generated++;
    return {response:{schemaVersion:1,sessionId:backend.session.sessionId,turnId:backend.turnId,
      topicId:backend.session.topicId,requestedLanguage:'en',responseLanguage:'en',languageFallback:false,
      intent:'explain',state:'ready',explanation:'R2 durable lost response',explanationReview:'unreviewed_ai',verifiedRefs:[]}};
  }},sessionId,{requestId,revision:1,step,objective,kind:'explain'},
    {purpose:'explain',scope:'in_scope',objectiveId:objective,studentMessage:'synthetic private reply'},
    {subjectId:'demo:subject:science',learning:{lastAnswer:'unknown',hintsUsed:0,difficulty:1},
      assessment:{protected:false},assetCandidates:[],activityCandidates:[]});
  assert.equal(generated,1);
} finally {db.close();}
