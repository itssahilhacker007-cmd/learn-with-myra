import type { AssessmentCatalog } from '../assessment/catalog';
import type { AssetCatalog } from '../assets/catalog';
import type { EducationalActivityCatalog } from '../activities/catalog';
import type { CurriculumIndex } from '../curriculum/index';
import type { InstructionV1, Material } from './types';
import type { AssetId, ActivityId } from '../../shared/education/contracts.v1';

export interface InstructionAuthorities {
  assessment?: AssessmentCatalog;
  assets?: AssetCatalog;
  activities?: EducationalActivityCatalog;
}
export type CatalogFactory = (index: CurriculumIndex) => InstructionAuthorities;

export function resourceStatus(index: CurriculumIndex, m: Material, authorities: InstructionAuthorities) {
  if (!m.resource) return 'none';
  if (m.resource.includes(':asset:')) {
    if (!authorities.assets) return 'unavailable';
    if (authorities.assets.index.digest !== index.digest) throw Error('Incompatible asset catalog');
    const asset = authorities.assets.get(m.resource as AssetId);
    if (asset.status !== 'approved' || !asset.topicIds.includes(m.scope.topicId)
      || !m.scope.conceptId || !asset.conceptIds.includes(m.scope.conceptId)
      || !asset.supportedLanguages.includes(m.language)
      || !['example','alternative_explanation','guided_steps','reinforcement'].includes(m.purpose)) throw Error('Incompatible instructional asset');
  } else {
    if (!authorities.activities) return 'unavailable';
    if (authorities.activities.index.digest !== index.digest) throw Error('Incompatible activity catalog');
    const activity = authorities.activities.get(m.resource as ActivityId);
    if (activity.topicId !== m.scope.topicId || !activity.game.objectiveIds.includes(m.scope.objectiveId)
      || m.purpose !== 'reinforcement' || !activity.questionIds.every(q =>
        authorities.activities!.question(q).availableLanguages.includes(m.language))) throw Error('Incompatible instructional activity');
  }
  return 'catalog_validated' as const;
}

export function validateAuthorities(index: CurriculumIndex, companion: InstructionV1, authorities: InstructionAuthorities) {
  for (const a of companion.alignments) {
    const catalog = authorities.assessment;
    if (!catalog || catalog.index.digest !== index.digest) throw Error('Matching authoritative assessment catalog required');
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
    resourceStatus(index,m,authorities);
  }
}
