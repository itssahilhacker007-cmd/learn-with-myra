import type { ActivityId, CompleteActivityRequest, CompleteActivityResponse,
  StartActivityResponse } from '../../shared/education/contracts.v1';
import { requireAuthorizedLearner, type AuthorizedLearnerContext } from '../storage/identity';
import { ActivityError, authorizeSyntheticActivityOutcome, getOrStartActivity, getOwnedRun,
  requireMatchingRunDefinition } from '../storage/activityRepo';
import { requireActiveCurriculumSession } from '../storage/questionRepo';
import type { StudentDatabase } from '../storage/sqlite';
import { LearningService } from '../storage/learningService';
import { EducationalActivityCatalog, EducationalActivityError } from './catalog';
import { evaluateActivity } from './evaluate';

export class EducationalActivityService {
  constructor(private readonly db: StudentDatabase, private readonly learning: LearningService,
    private readonly catalog: EducationalActivityCatalog) {}

  private language(context: AuthorizedLearnerContext, sessionId: string): 'en' | 'mr' | 'mixed' {
    const learnerId = requireAuthorizedLearner(this.db, context);
    const row = this.db.prepare(`SELECT requested_language FROM learning_sessions
      WHERE learner_id = ? AND session_id = ?`).get(learnerId, sessionId);
    if (!row || !['en', 'mr', 'mixed'].includes(row.requested_language as string)) {
      throw new EducationalActivityError('INVALID_ACTIVITY');
    }
    return row.requested_language as 'en' | 'mr' | 'mixed';
  }

  start(context: AuthorizedLearnerContext, sessionId: string, activityId: ActivityId, nowMs: number): StartActivityResponse {
    this.catalog.get(activityId);
    const language = this.language(context, sessionId);
    return getOrStartActivity(this.db, context, this.catalog.forLanguage(language), sessionId, activityId, nowMs);
  }

  complete(context: AuthorizedLearnerContext, runId: string,
    request: CompleteActivityRequest): CompleteActivityResponse {
    const run = getOwnedRun(this.db, context, runId);
    const language = this.language(context, run.sessionId);
    const catalog = this.catalog.forLanguage(language);
    return this.learning.recordEvaluatedActivity(context, catalog, runId, request, (nowMs) => {
      const current = requireMatchingRunDefinition(this.db, context, catalog, runId);
      if (current.state === 'completed') throw new ActivityError('ACTIVITY_ALREADY_COMPLETED');
      if (current.state !== 'active') throw new ActivityError('RUN_NOT_ACTIVE');
      const session = requireActiveCurriculumSession(this.db, context, current.sessionId,
        this.catalog.index, nowMs);
      const definition = this.catalog.get(current.activityId);
      if (definition.game.gameId !== current.gameId || definition.ruleVersion !== current.activityRuleVersion
        || current.curriculumDigest !== this.catalog.index.digest
        || session.chapterId !== definition.chapterId || session.topicId !== definition.topicId
        || (session.objectiveId !== null && !definition.game.objectiveIds.includes(session.objectiveId))) {
        throw new EducationalActivityError('INVALID_ACTIVITY');
      }
      const result = evaluateActivity(this.catalog, current.activityId, language, request);
      return authorizeSyntheticActivityOutcome(this.db, context, catalog, runId, request, result, nowMs);
    });
  }
}
