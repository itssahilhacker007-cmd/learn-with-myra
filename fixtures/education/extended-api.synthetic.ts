import type { AssetManifest, ActivityId, GameDefinition, QuestionId } from '../../shared/education/contracts.v1';
import type { CurriculumIndex } from '../../education/curriculum/index';
import type { AssessmentCatalog } from '../../education/assessment/catalog';

/** Fictional metadata only. Registry keys do not resolve to media files. */
export function syntheticAssetManifests(): AssetManifest[] {
  const license = { source: 'fictional classroom drawing', owner: 'fictional fixture owner',
    licenseId: 'synthetic-fixture-only', usageEvidence: 'fictional_fixture: internal synthetic test',
    evidenceKind: 'fictional_fixture' as const };
  return [
    { schemaVersion: 1, assetId: 'demo:asset:lamp-image', type: 'image',
      chapterId: 'demo:chapter:lamp-globe', topicIds: ['demo:topic:lamp-globe-model'],
      conceptIds: ['demo:concept:lit-side'], supportedLanguages: ['en', 'mr'],
      renditions: [
        { renditionId: 'demo:rendition:lamp-en', role: 'primary', language: 'en',
          registryKey: 'synthetic.lamp.en', mediaType: 'image/png' },
        { renditionId: 'demo:rendition:lamp-mr', role: 'primary', language: 'mr',
          registryKey: 'synthetic.lamp.mr', mediaType: 'image/png' },
      ], sceneIds: [], animationIds: [], playbackActions: [], highlightableElementIds: [],
      license, status: 'approved' },
    { schemaVersion: 1, assetId: 'demo:asset:cards-image', type: 'image',
      chapterId: 'demo:chapter:event-cards', topicIds: ['demo:topic:event-cards-order'],
      conceptIds: ['demo:concept:card-order'], supportedLanguages: ['en'],
      renditions: [{ renditionId: 'demo:rendition:cards-en', role: 'primary', language: 'en',
        registryKey: 'synthetic.cards.en', mediaType: 'image/png' }],
      sceneIds: [], animationIds: [], playbackActions: [], highlightableElementIds: [],
      license, status: 'approved' },
    { schemaVersion: 1, assetId: 'demo:asset:draft-image', type: 'image',
      chapterId: 'demo:chapter:lamp-globe', topicIds: ['demo:topic:lamp-globe-model'],
      conceptIds: ['demo:concept:turning-model'], supportedLanguages: ['en'],
      renditions: [{ renditionId: 'demo:rendition:draft-en', role: 'primary', language: 'en',
        registryKey: 'synthetic.draft.en', mediaType: 'image/png' }],
      sceneIds: [], animationIds: [], playbackActions: [], highlightableElementIds: [],
      license, status: 'draft' },
  ];
}

export interface SyntheticActivityDefinition {
  activityId: ActivityId;
  subjectId: 'demo:subject:science' | 'demo:subject:history';
  chapterId: 'demo:chapter:lamp-globe' | 'demo:chapter:event-cards';
  topicId: 'demo:topic:lamp-globe-model' | 'demo:topic:event-cards-order';
  game: GameDefinition;
  ruleVersion: 'synthetic-activity-1';
  questionIds: QuestionId[];
  curriculum: { packageId: string; contentVersion: string; digest: string; publicationId: string };
}
export function syntheticActivityDefinitions(index: CurriculumIndex, _assessment: AssessmentCatalog): SyntheticActivityDefinition[] {
  const curriculum = { packageId: index.packageId, contentVersion: index.contentVersion,
    digest: index.digest, publicationId: index.publicationId };
  return [
    { activityId: 'demo:activity:lamp-practice', subjectId: 'demo:subject:science',
      chapterId: 'demo:chapter:lamp-globe', topicId: 'demo:topic:lamp-globe-model', curriculum,
      game: { schemaVersion: 1, gameId: 'demo:game:lamp-practice', activityId: 'demo:activity:lamp-practice',
        renderer: '2d', objectiveIds: ['demo:objective:describe-light'],
        answerKinds: ['choice', 'text', 'arrangement'], serverRuleId: 'synthetic-activity-1' },
      ruleVersion: 'synthetic-activity-1',
      questionIds: ['demo:question:lamp-a', 'demo:question:lamp-text', 'demo:question:lamp-order'] },
    { activityId: 'demo:activity:cards-practice', subjectId: 'demo:subject:history',
      chapterId: 'demo:chapter:event-cards', topicId: 'demo:topic:event-cards-order', curriculum,
      game: { schemaVersion: 1, gameId: 'demo:game:cards-practice', activityId: 'demo:activity:cards-practice',
        renderer: '3d', objectiveIds: ['demo:objective:order-cards'],
        answerKinds: ['arrangement'], serverRuleId: 'synthetic-activity-1' },
      ruleVersion: 'synthetic-activity-1', questionIds: ['demo:question:cards-order'] },
  ];
}
