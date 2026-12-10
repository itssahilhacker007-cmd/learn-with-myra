import { AssessmentCatalog } from '../assessment/catalog';
import { AssetCatalog } from '../assets/catalog';
import { EducationalActivityCatalog } from '../activities/catalog';
import type { CurriculumIndex } from '../curriculum/index';
import type { InstructionV1, Material } from './types';
import type { AssetId, ActivityId } from '../../shared/education/contracts.v1';

export interface InstructionAuthorities {
  assessment?: AssessmentCatalog;
  assets?: AssetCatalog;
  activities?: EducationalActivityCatalog;
}
export type CatalogFactory = (index: CurriculumIndex) => InstructionAuthorities;

/** Only read methods bound to the original catalog's private definition maps survive admission. */
export interface AdmittedCatalogs {
  readonly assessment?: Readonly<Pick<AssessmentCatalog, 'get'>>;
  readonly assets?: Readonly<Pick<AssetCatalog, 'get'>>;
  readonly activities?: Readonly<Pick<EducationalActivityCatalog, 'get' | 'question'>>;
}

function validateResource(m: Material, authorities: AdmittedCatalogs) {
  if (!m.resource) return 'none';
  if (m.resource.includes(':asset:')) {
    if (!authorities.assets) return 'unavailable';
    const asset = authorities.assets.get(m.resource as AssetId);
    if (asset.status !== 'approved' || !asset.topicIds.includes(m.scope.topicId)
      || !m.scope.conceptId || !asset.conceptIds.includes(m.scope.conceptId)
      || !asset.supportedLanguages.includes(m.language)
      || !['example','alternative_explanation','guided_steps','reinforcement'].includes(m.purpose)) throw Error('Incompatible instructional asset');
  } else {
    if (!authorities.activities) return 'unavailable';
    const activity = authorities.activities.get(m.resource as ActivityId);
    if (activity.topicId !== m.scope.topicId || !activity.game.objectiveIds.includes(m.scope.objectiveId)
      || m.purpose !== 'reinforcement' || !activity.questionIds.every(q =>
        authorities.activities!.question(q).availableLanguages.includes(m.language))) throw Error('Incompatible instructional activity');
  }
  return 'catalog_validated' as const;
}

export function validateCatalogBinding(index: CurriculumIndex, companion: InstructionV1,
  { assessment, assets, activities }: InstructionAuthorities): AdmittedCatalogs {
  if ([assessment, assets, activities].some(catalog => catalog && catalog.index !== index)) {
    throw Error('Matching authoritative curriculum index required');
  }
  if (index.trust !== 'synthetic' && (assessment || assets || activities)) {
    throw Error('External catalog publication approval unavailable');
  }
  if (assessment && activities && activities.assessment !== assessment) {
    throw Error('Activity and instructional assessment authorities differ');
  }
  const authorities = Object.freeze({
    assessment: assessment && Object.freeze({ get: AssessmentCatalog.prototype.get.bind(assessment) }),
    assets: assets && Object.freeze({ get: AssetCatalog.prototype.get.bind(assets) }),
    activities: activities && Object.freeze({
      get: EducationalActivityCatalog.prototype.get.bind(activities),
      question: EducationalActivityCatalog.prototype.question.bind(activities),
    }),
  });
  for (const a of companion.alignments) {
    const catalog = authorities.assessment;
    if (!catalog) throw Error('Matching authoritative assessment catalog required');
    const q = catalog.get(a.questionId);
    if (q.topicId !== a.scope.topicId || q.objectiveId !== a.scope.objectiveId || q.ruleVersion !== a.ruleVersion
      || a.languages.some(l => !q.availableLanguages.includes(l))) throw Error('Incompatible question alignment');
  }
  for (const m of companion.materials) {
    if (m.misconception) {
      const definition = authorities.assessment!.get(m.misconception.questionId);
      if (definition.objectiveId !== m.scope.objectiveId || !definition.availableLanguages.includes(m.language)
        || !definition.misconceptions?.some(mapping => mapping.id === m.misconception!.mappingId
          && mapping.objectiveId === m.scope.objectiveId && mapping.ruleVersion === definition.ruleVersion)) {
        throw Error('Incompatible misconception mapping');
      }
    }
    validateResource(m, authorities);
  }
  return authorities;
}

export function admittedResourceStatus(index: CurriculumIndex, materialId: Material['id']) {
  const material = index.instruction()?.materials.find(entry => entry.id === materialId);
  const binding = index.instructionalCatalogs();
  if (!material || !binding) throw Error('Instructional association was not admitted');
  return validateResource(material, binding);
}
