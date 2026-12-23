// Opt-in synthetic evaluation only. Run manually with node --import tsx.
import { CurriculumTeachingService } from '../../education/curriculum/teachingService';
import { EducationError, LocalOllamaProvider } from '../../education/teacher';
import { TeachingEngine } from '../../education/teaching/engine';
import { LocalTeachingModel } from '../../education/teaching/localModel';
import type { TeachingModel, TeachingRequest } from '../../education/teaching/types';
import { syntheticApiCatalog } from '../../fixtures/education/api.synthetic';
import type { Language } from '../../shared/education/contracts.v1';

type Move = NonNullable<TeachingRequest['guided']>['move'];
const cases: [Language,string,Move][] = [
  ['en','Which side is lit?', 'direct'], ['en','Why?', 'reason'],
  ['en','Is that always true?', 'bounds'], ['en','Quick recap', 'recap'],
  ['mr','खूण का उजळते?', 'direct'], ['mixed','Why asa hota?', 'reason'],
  ['en','He kasa hota?', 'reason'], ['en','What happens next?', 'predict'],
];
const { index } = syntheticApiCatalog();
const objectiveId = 'demo:objective:describe-light';
const currentMaterial = index.recordsFor('objective',objectiveId).find(r=>r.recordKey==='demo:knowledge:lamp-question-en')!.text;
// Distinct opt-in probes keep short artificial deadlines out of the quality sample.
const interrupts = process.argv.includes('--interrupts');
const continuity = process.argv.includes('--continuity');
// R1 probe isolates model loading from the HTTP controller's 30-second deadline.
const recoveryOnly = continuity && process.argv.includes('--provider-4b');
for (const comparisonModel of recoveryOnly ? [false] : [false,true]) {
  if (interrupts) {
    for (const cancel of [true,false]) {
      let sent = false;
      const transport: typeof fetch = (url,init) => {
        if (String(url).endsWith('/api/chat')) sent = true;
        return fetch(url,init);
      };
      const provider = new LocalOllamaProvider(transport,cancel ? 30000 : 500);
      const probe = new LocalTeachingModel(provider,{comparisonModel});
      const start = performance.now();
      try {
        await probe.generate('Explain only the supplied fictional example.', 'The lamp is fixed.',
          cancel ? AbortSignal.timeout(500) : undefined);
        throw Error('Unexpected successful completion');
      } catch (error) {
        if (!(error instanceof EducationError) || error.code !== (cancel ? 'CANCELLED' : 'TIMEOUT') || !sent) throw error;
        console.log({comparisonModel,sent,code:error.code,ms:Math.round(performance.now()-start)});
      }
    }
    continue;
  }
  const model = new LocalTeachingModel(undefined,{comparisonModel});
  let raw = '', failure = '';
  const observe: TeachingModel = { async generate(...args) {
    try { raw = await model.generate(...args); return raw; }
    catch (error) { failure = error instanceof Error ? error.name : 'error'; throw error; }
  }};
  const teacher = new CurriculumTeachingService(index,new TeachingEngine(observe));
  const sequence: typeof cases = continuity
    ? [['en','What changes when I turn it?', 'direct'], ['en','Explain that again.', 'direct']]
    : cases;
  let previousExplanation: string | undefined;
  for (const [n,[requestedLanguage,studentMessage,move]] of sequence.entries()) {
    raw = ''; failure = '';
    const start = performance.now();
    const signal = AbortSignal.timeout(recoveryOnly ? 120_000 : 30_000);
    const {response} = await teacher.teach({signal,backend:{
      session:{sessionId:'session:synthetic-p5',topicId:'demo:topic:lamp-globe-model',requestedLanguage,
        state:'active',startedAt:'2026-01-01T00:00:00Z'},
      turnId:'turn:p5-'+n as `turn:${string}`,subjectId:'demo:subject:science',chapterId:'demo:chapter:lamp-globe',
      learning:{lastAnswer:'unknown',hintsUsed:0,difficulty:1},assessment:{protected:false},assetCandidates:[],activityCandidates:[],
    },request:{purpose:'explain',objectiveId:continuity?'demo:objective:describe-turning':objectiveId,
      scope:'in_scope',studentMessage,guided:{move,currentMaterial:continuity?undefined:currentMaterial,previousExplanation}}});
    if (continuity) previousExplanation=response.explanation;
    console.log(JSON.stringify({model:comparisonModel?'9b':'4b',n,ms:Math.round(performance.now()-start),
      requestedLanguage,studentMessage,review:response.explanationReview,output:response.explanation,
      generated:!!raw,timeout:signal.aborted,failure}));
    if (signal.aborted || failure) break;
  }
}
