import base from './curriculum.v1.synthetic.json';
import type { CurriculumPackage, KnowledgeRecord } from '../../education/curriculum/types';
import type { InstructionScope, InstructionV1, Material } from '../../education/instruction/types';
import { validateCurriculumPackage } from '../../education/curriculum/validate';
import { syntheticAssessmentCatalog } from './assessment.synthetic';
import { syntheticAssetManifests, syntheticActivityDefinitions } from './extended-api.synthetic';
import { AssetCatalog } from '../../education/assets/catalog';
import { EducationalActivityCatalog } from '../../education/activities/catalog';
import type { CurriculumIndex } from '../../education/curriculum/index';

export function fictionalAuthorities(index: CurriculumIndex) {
  const assessment = syntheticAssessmentCatalog(index);
  return { assessment, assets: new AssetCatalog(index, syntheticAssetManifests()),
    activities: new EducationalActivityCatalog(index, assessment, syntheticActivityDefinitions(index, assessment)) };
}

export function fictionalInstructionPackage(): CurriculumPackage & { instruction: InstructionV1 } {
  const pkg = validateCurriculumPackage(structuredClone(base));
  const light: InstructionScope = { topicId:'demo:topic:lamp-globe-model', objectiveId:'demo:objective:describe-light' };
  const marked: InstructionScope = { ...light, conceptId:'demo:concept:lit-side' };
  const turning: InstructionScope = { ...light, objectiveId:'demo:objective:describe-turning' };
  const template = pkg.records.find(r => r.recordKey === 'demo:knowledge:lamp-evidence-en')!;
  const extra: KnowledgeRecord[] = [
    { ...template, recordKey:'demo:knowledge:lamp-detail', kind:'hint', hintLevel:2,
      text:'Keep the paper mark in view as you compare its position with the fixed lamp.' },
    { ...template, recordKey:'demo:knowledge:lamp-example', kind:'explanation',
      text:'In this fictional model, turn a marked ball while keeping the lamp still. Compare the mark before and after.' },
  ];
  pkg.records.push(...extra);
  const material = (name: string, purpose: Material['purpose'], record: string, language: 'en'|'mr' = 'en'): Material => ({
    id:`demo:instruction:${name}`, scope:marked, purpose, record:`demo:knowledge:${record}`, language, exposure:'unknown',
  });
  return { ...pkg, instruction: { version:1, relations:[
    { id:'demo:relation:observe-mark', kind:'supports', source:light, destination:marked,
      returnObjectiveId:light.objectiveId, evidence:['demo:knowledge:lamp-evidence-en','demo:knowledge:lamp-evidence-mr'] },
    { id:'demo:relation:observe-before-turning', kind:'prerequisite', source:turning, destination:marked,
      returnObjectiveId:turning.objectiveId, evidence:['demo:knowledge:lamp-fact-en'] },
  ], materials:[
    material('guide','guide','lamp-question-en'), material('small-clue','clue','lamp-hint-en'),
    material('small-clue-mr','clue','lamp-hint-mr','mr'), material('detail','detail','lamp-detail'),
    { ...material('worked','example','lamp-example'), resource:'demo:asset:lamp-image', exposure:['demo:exposure:facing'] },
    { ...material('alternative','alternative_explanation','lamp-misconception-en'),
      misconception:{questionId:'demo:question:lamp-a',mappingId:'synthetic-facing-side-confusion'} },
    material('reinforce','reinforcement','lamp-fact-en'),
  ], alignments:[
    { questionId:'demo:question:lamp-a', scope:light, equivalentGroup:'demo:equivalent:observe',
      exposureFamily:'demo:exposure:facing', difficulty:1, ruleVersion:'synthetic-assessment-2', languages:['en','mr'] },
    { questionId:'demo:question:lamp-order', scope:light, equivalentGroup:'demo:equivalent:observe',
      exposureFamily:'demo:exposure:procedure', difficulty:2, ruleVersion:'synthetic-assessment-2', languages:['en','mr'] },
  ] } };
}
