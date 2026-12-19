import original from './curriculum.v1.synthetic.json';
import { fictionalAuthorities, fictionalInstructionPackage } from './instruction.synthetic';
import { loadSyntheticPackage } from '../../education/curriculum/ingest';
import { CurriculumIndex } from '../../education/curriculum/index';
import { AssessmentCatalog } from '../../education/assessment/catalog';
import { syntheticAssessmentDefinitions } from './assessment.synthetic';

/** Validated, fictional data; this module has no textbook publication authority. */
function instructionalPackage() {
  const curriculum = fictionalInstructionPackage();
  const { materials, alignments, relations } = curriculum.instruction;
  const light = materials[0].scope;
  const turning = relations.find(r => r.kind === 'prerequisite')!.source;
  const question = curriculum.records.find(r => r.recordKey === 'demo:knowledge:lamp-question-en')!;
  const example = curriculum.records.find(r => r.recordKey === 'demo:knowledge:lamp-example')!;
  curriculum.records.push(
    { ...example, kind: 'evidence', recordKey: 'demo:knowledge:turning-evidence',
      conceptIds: ['demo:concept:turning-model'], objectiveIds: [turning.objectiveId],
      text: 'In this fictional model, a mark on the turning ball can move from facing the fixed lamp to facing away.' },
    { ...question, recordKey: 'demo:knowledge:turning-guide', questionId: 'demo:question:turn-guide',
      conceptIds: ['demo:concept:turning-model'], objectiveIds: [turning.objectiveId],
      text: 'What changes when you turn the marked ball while keeping the lamp still?' },
    { ...question, recordKey: 'demo:knowledge:compare', questionId: 'demo:question:compare',
      text: 'Compare the two marks. What do you observe about each one as the ball turns?' },
    { ...example, recordKey: 'demo:knowledge:steps',
      text: 'Hold the lamp still. Mark one point on the ball. Turn the ball slowly and watch that point.' },
  );
  materials.push(
    { id: 'demo:instruction:turn', scope: turning, purpose: 'guide', language: 'en',
      record: 'demo:knowledge:turning-guide', exposure: 'unknown' },
    { id: 'demo:instruction:compare', scope: light, purpose: 'diagnostic', language: 'en',
      record: 'demo:knowledge:compare', exposure: 'unknown' },
    { id: 'demo:instruction:steps', scope: light, purpose: 'guided_steps', language: 'en',
      record: 'demo:knowledge:steps', exposure: 'unknown' },
  );
  alignments.push({ ...alignments[0], questionId: 'demo:question:lamp-text',
    exposureFamily: 'demo:exposure:description', equivalentGroup: 'demo:equivalent:description' });
  return curriculum;
}

export function syntheticApiCatalog(legacy = false) {
  const snapshot = legacy ? loadSyntheticPackage(JSON.stringify(original))
    : loadSyntheticPackage(JSON.stringify(instructionalPackage()), fictionalAuthorities);
  const index = new CurriculumIndex(snapshot);
  const definitions = syntheticAssessmentDefinitions(index);
  return { curriculum: snapshot.package, index, definitions,
    assessment: AssessmentCatalog.synthetic(index, definitions) };
}
