import { createHash } from 'node:crypto';
import type { Language } from '../../shared/education/contracts.v1';
import type { AssessmentCatalog } from '../assessment/catalog';
import type { CurriculumIndex } from '../curriculum/index';
import type { BackendActivity } from '../storage/activityRepo';

function canonical(value: unknown): string {
  if (value === null || typeof value === 'string' || typeof value === 'boolean'
    || (typeof value === 'number' && Number.isFinite(value))) return JSON.stringify(value);
  if (Array.isArray(value)) return `[${value.map(canonical).join(',')}]`;
  if (!value || typeof value !== 'object' || Object.getPrototypeOf(value) !== Object.prototype) {
    throw new Error('INVALID_ACTIVITY_DEFINITION');
  }
  const record = value as Record<string, unknown>;
  return `{${Object.keys(record).sort().map((key) => `${JSON.stringify(key)}:${canonical(record[key])}`).join(',')}}`;
}

/** The trusted assessment catalog supplies both delivery and protected scoring semantics. */
export function activityDefinitionFingerprint(index: CurriculumIndex, entry: BackendActivity,
  assessment?: AssessmentCatalog, language?: Language): string {
  if (Boolean(assessment) !== Boolean(language) || (assessment && assessment.index !== index)) {
    throw new Error('INVALID_ACTIVITY_DEFINITION');
  }
  const definitions = assessment ? entry.questions.map((question) => {
    const definition = assessment.get(question.questionId);
    if (canonical(assessment.publicQuestion(question.questionId, language!)) !== canonical(question)) {
      throw new Error('INVALID_ACTIVITY_DEFINITION');
    }
    return definition;
  }) : undefined;
  const projections = assessment ? entry.questions.map((question) => ({
    questionId: question.questionId,
    languages: (['en', 'mr', 'mixed'] as const).map((requestedLanguage) => ({
      requestedLanguage,
      scope: assessment.scope(assessment.get(question.questionId), requestedLanguage),
      delivery: assessment.publicQuestion(question.questionId, requestedLanguage),
    })),
  })) : undefined;
  const semantic = {
    format: 'activity-definition-v1',
    policy: assessment ? 'validated-assessment' : 'synthetic-test-public-only',
    curriculum: { packageId: index.packageId, contentVersion: index.contentVersion,
      digest: index.digest, publicationId: index.publicationId },
    subjectId: entry.subjectId, game: entry.game, activityRuleVersion: entry.activityRuleVersion,
    questions: entry.questions, definitions: definitions ?? null, projections: projections ?? null,
  };
  return `v1:${createHash('sha256').update(canonical(semantic)).digest('hex')}`;
}
