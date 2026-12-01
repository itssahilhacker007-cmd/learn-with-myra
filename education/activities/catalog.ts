import type { ActivityId, Language, QuestionId } from '../../shared/education/contracts.v1';
import type { CurriculumIndex } from '../curriculum/index';
import { AssessmentCatalog } from '../assessment/catalog';
import type { AssessmentDefinition } from '../assessment/types';
import { ActivityCatalog, type BackendActivity } from '../storage/activityRepo';
import type { SyntheticActivityDefinition } from '../../fixtures/education/extended-api.synthetic';

export class EducationalActivityError extends Error {
  constructor(readonly code: 'INVALID_ACTIVITY' | 'UNCERTAIN_ACTIVITY') { super(code); }
}
const validId = (kind: string, value: string) => new RegExp(`^[A-Za-z0-9_-]+:${kind}:[A-Za-z0-9_-]{1,120}$`).test(value);

/** Trusted synthetic composition; public question projections come from the validated assessment catalog. */
export class EducationalActivityCatalog {
  readonly #entries = new Map<ActivityId, SyntheticActivityDefinition>();
  readonly #questions = new Map<QuestionId, AssessmentDefinition>();
  constructor(readonly index: CurriculumIndex, readonly assessment: AssessmentCatalog,
    definitions: readonly SyntheticActivityDefinition[]) {
    if (index.trust !== 'synthetic' || assessment.index !== index || !Array.isArray(definitions)
      || definitions.length < 1 || definitions.length > 50) throw new EducationalActivityError('INVALID_ACTIVITY');
    for (const raw of definitions) {
      let entry: SyntheticActivityDefinition;
      try { entry = structuredClone(raw); } catch { throw new EducationalActivityError('INVALID_ACTIVITY'); }
      if (!entry || Object.keys(entry).some((key) => !['activityId', 'subjectId', 'chapterId', 'topicId',
        'game', 'ruleVersion', 'questionIds', 'curriculum'].includes(key))
        || !validId('activity', entry.activityId) || this.#entries.has(entry.activityId)
        || entry.ruleVersion !== 'synthetic-activity-1' || entry.game.serverRuleId !== entry.ruleVersion
        || entry.game.activityId !== entry.activityId || !['2d', '3d'].includes(entry.game.renderer)
        || !Array.isArray(entry.questionIds) || entry.questionIds.length < 1 || entry.questionIds.length > 20
        || new Set(entry.questionIds).size !== entry.questionIds.length
        || entry.curriculum.packageId !== index.packageId || entry.curriculum.contentVersion !== index.contentVersion
        || entry.curriculum.digest !== index.digest || entry.curriculum.publicationId !== index.publicationId
        || !Array.isArray(entry.game.objectiveIds) || entry.game.objectiveIds.length < 1
        || new Set(entry.game.objectiveIds).size !== entry.game.objectiveIds.length
        || !Array.isArray(entry.game.answerKinds) || !entry.game.answerKinds.length) {
        throw new EducationalActivityError('INVALID_ACTIVITY');
      }
      try {
        for (const objectiveId of entry.game.objectiveIds) index.scope({ subjectId: entry.subjectId,
          chapterId: entry.chapterId, topicId: entry.topicId, objectiveId });
        const kinds = new Set<string>();
        for (const questionId of entry.questionIds) {
          const question = assessment.get(questionId);
          if (question.subjectId !== entry.subjectId || question.chapterId !== entry.chapterId
            || question.topicId !== entry.topicId || !entry.game.objectiveIds.includes(question.objectiveId)
            || question.ruleVersion !== 'synthetic-assessment-2') throw new Error('scope');
          kinds.add(question.protectedAnswer.kind);
          this.#questions.set(questionId, question);
        }
        if (entry.game.answerKinds.length !== kinds.size
          || entry.game.answerKinds.some((kind) => !kinds.has(kind))) throw new Error('answer kinds');
      } catch { throw new EducationalActivityError('INVALID_ACTIVITY'); }
      this.#entries.set(entry.activityId, entry);
    }
    // Validate the composed storage catalog for both supported projection languages at startup.
    this.forLanguage('en');
    this.forLanguage('mr');
  }
  get(activityId: ActivityId): SyntheticActivityDefinition {
    const entry = this.#entries.get(activityId);
    if (!entry) throw new EducationalActivityError('INVALID_ACTIVITY');
    return structuredClone(entry);
  }
  question(questionId: QuestionId): AssessmentDefinition {
    const question = this.#questions.get(questionId);
    if (!question) throw new EducationalActivityError('INVALID_ACTIVITY');
    return structuredClone(question);
  }
  forLanguage(language: Language): ActivityCatalog {
    if (!['en', 'mr', 'mixed'].includes(language)) throw new EducationalActivityError('INVALID_ACTIVITY');
    const entries: BackendActivity[] = Array.from(this.#entries.values(), (definition) => ({
      subjectId: definition.subjectId, game: structuredClone(definition.game),
      activityRuleVersion: definition.ruleVersion,
      questions: definition.questionIds.map((id) => this.assessment.publicQuestion(id, language)),
    }));
    return new ActivityCatalog(this.index, entries, this.assessment, language);
  }
}
