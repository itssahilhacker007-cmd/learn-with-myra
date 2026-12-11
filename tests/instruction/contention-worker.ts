import { randomUUID } from 'node:crypto';
import { openStudentDatabase } from '../../education/storage/sqlite';
import { SyntheticIdentityResolver } from '../../education/storage/identity';
import { CurriculumIndex } from '../../education/curriculum/index';
import { loadSyntheticPackage } from '../../education/curriculum/ingest';
import { applyInstruction } from '../../education/instruction/checkRepo';
import { syntheticAssessmentCatalog } from '../../fixtures/education/assessment.synthetic';
import { fictionalInstructionPackage } from '../../fixtures/education/instruction.synthetic';
import { SYNTHETIC_STORAGE_SECRET } from '../../fixtures/education/storage.synthetic';
import { SYNTHETIC_LEDGER } from '../../fixtures/education/learning-services.synthetic';

const [dir,bindingKey,sessionId]=process.argv.slice(2);
const db=openStudentDatabase({studentDataDir:dir,busyTimeoutMs:5000});
const owner=new SyntheticIdentityResolver(db,{bindingKey,secret:SYNTHETIC_STORAGE_SECRET}).resolve();
const index=new CurriculumIndex(loadSyntheticPackage(JSON.stringify(fictionalInstructionPackage()),
  i=>({assessment:syntheticAssessmentCatalog(i)})));
process.once('message',()=>{
  try {
    applyInstruction({db,index,owner,sessionId,now:1500},SYNTHETIC_LEDGER,{
      requestId:randomUUID(),step:null,revision:0,kind:'start',objective:'demo:objective:describe-light'
    },{type:'material',material:'demo:instruction:guide',alternate:false});
    process.send!('committed');
  } catch(error) { process.send!(String(error)); }
  finally {db.close();process.disconnect();}
});
process.send!('ready');
