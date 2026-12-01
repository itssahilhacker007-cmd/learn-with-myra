import curriculum from './curriculum.v1.synthetic.json';
import { loadSyntheticPackage } from '../../education/curriculum/ingest';
import { CurriculumIndex } from '../../education/curriculum/index';
import { AssessmentCatalog } from '../../education/assessment/catalog';
import { syntheticAssessmentDefinitions } from './assessment.synthetic';

/** Validated, fictional data; this module has no textbook publication authority. */
export function syntheticApiCatalog() {
  const snapshot = loadSyntheticPackage(JSON.stringify(curriculum));
  const index = new CurriculumIndex(snapshot);
  const definitions = syntheticAssessmentDefinitions(index);
  return { curriculum: snapshot.package, index, definitions,
    assessment: AssessmentCatalog.synthetic(index, definitions) };
}
