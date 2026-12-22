import { writeTransaction } from '../storage/transaction';
import { verifyCheckDefinition } from '../instruction/checkRepo';
import type { ObjectiveId, ObjectiveProgressState, QuestionDelivery, QuestionId, GetQuestionResponse, SubmitAnswerRequest,
  SubmitAnswerResponse } from '../../shared/education/contracts.v1';
import { getOwnedProgress, authorizeSyntheticProgressEvent } from '../storage/progressRepo';
import { authorizeSyntheticAssessmentOutcome } from '../storage/assessmentRepo';
import { requireAuthorizedLearner, type AuthorizedLearnerContext } from '../storage/identity';
import { LearningService } from '../storage/learningService';
import { getExactOwnedIssue, getOrIssueQuestionInTransaction, requireActiveCurriculumSession } from '../storage/questionRepo';
import type { StudentDatabase } from '../storage/sqlite';
import { AssessmentCatalog } from './catalog';
import { selectAdaptiveAction } from './adaptivePolicy';
import { supportedMisconception } from './misconceptions';
import { evaluateAnswer } from './evaluate';
import { selectFeedback } from './feedback';
import { deriveSyntheticMastery, SYNTHETIC_MASTERY_V2,
  type ScoredEvidence, type SyntheticMasteryConfig } from './masteryPolicy';
import type { AssessmentDecision } from './types';

// Only a fresh evaluator decision can attach evidence to the opaque outcome.
const decisions = new WeakMap<object, Readonly<{ seal: string; mapping: string | null }>>();
export function assessmentDecisionFor(outcome: object) { return decisions.get(outcome); }

export type AssessmentServiceResult = { kind: 'graded'; response: SubmitAnswerResponse }
  | { kind: 'unscored'; status: 'uncertain' | 'invalid'; decision: AssessmentDecision };

class UnscoredAssessment extends Error {
  constructor(readonly result: Extract<AssessmentServiceResult, { kind: 'unscored' }>) { super(result.status); }
}

/** Internal-only deterministic policy; no student route or model grading. */
export class AssessmentService {
  constructor(private readonly db: StudentDatabase, private readonly learning: LearningService,
    private readonly catalog: AssessmentCatalog,
    private readonly mastery: SyntheticMasteryConfig = SYNTHETIC_MASTERY_V2) {}

  issue(context: AuthorizedLearnerContext, sessionId: string, questionId: QuestionId,
    ttlMs: number): QuestionDelivery {
    const learnerId = requireAuthorizedLearner(this.db, context);
    if (this.catalog.get(questionId).ruleVersion !== this.mastery.assessmentRuleVersion) {
      throw new Error('ASSESSMENT_RULE_INCOMPATIBLE');
    }
    const session = this.db.prepare('SELECT requested_language FROM learning_sessions WHERE learner_id = ? AND session_id = ?')
      .get(learnerId, sessionId) as { requested_language: 'en' | 'mr' | 'mixed' } | undefined;
    if (!session) throw new Error('ASSESSMENT_SESSION_NOT_FOUND');
    return this.learning.issueAuthorizedQuestion(context,
      this.catalog.questionCatalog(session.requested_language), sessionId, questionId, ttlMs);
  }

  issueOrRecover(context: AuthorizedLearnerContext, sessionId: string,
    objectiveId: ObjectiveId | undefined, nowMs: number, ttlMs: number): GetQuestionResponse {
    const learnerId = requireAuthorizedLearner(this.db, context);
    const session = this.sessionLanguage(learnerId, sessionId);
    return writeTransaction(this.db, () => {
      const issue=getOrIssueQuestionInTransaction(this.db,context,this.catalog.questionCatalog(session),sessionId,
        objectiveId,this.mastery.assessmentRuleVersion,nowMs,ttlMs);
      verifyCheckDefinition(this.db,learnerId,sessionId,issue.questionIssueId,this.catalog.index,this.catalog.get(issue.questionId));
      return issue;
    });
  }

  submit(context: AuthorizedLearnerContext, sessionId: string,
    request: SubmitAnswerRequest): AssessmentServiceResult {
    try {
      const learnerId = requireAuthorizedLearner(this.db, context);
      // The callback runs only for a fresh reservation, inside the existing short write transaction.
      const response = this.learning.recordAssessedAnswer(context,
        this.catalog.questionCatalog(this.sessionLanguage(learnerId, sessionId)), sessionId, request, (nowMs) => {
          const session = requireActiveCurriculumSession(this.db, context, sessionId, this.catalog.index, nowMs);
          const definition = this.catalog.get(request.questionId);
          if (definition.ruleVersion !== this.mastery.assessmentRuleVersion) {
            throw new Error('ASSESSMENT_RULE_INCOMPATIBLE');
          }
          this.catalog.index.scope({ subjectId: definition.subjectId, chapterId: session.chapterId,
            topicId: session.topicId, objectiveId: definition.objectiveId });
          if (definition.chapterId !== session.chapterId || definition.topicId !== session.topicId
            || (session.objectiveId !== null && session.objectiveId !== definition.objectiveId)) {
            throw new Error('ASSESSMENT_SCOPE_MISMATCH');
          }
          const issue = getExactOwnedIssue(this.db, context, sessionId, request.questionId,
            request.questionIssueId, nowMs);
          if (issue.objectiveId !== definition.objectiveId || issue.curriculumDigest !== this.catalog.index.digest
            || issue.assessmentRuleVersion !== definition.ruleVersion
            || issue.answerKind !== definition.protectedAnswer.kind) throw new Error('ASSESSMENT_ISSUE_MISMATCH');
          const seal = verifyCheckDefinition(this.db,learnerId,sessionId,issue.issueId,this.catalog.index,definition);
          const scope = this.catalog.scope(definition, session.requestedLanguage);
          const evaluation = evaluateAnswer(definition, scope, request.answer);
          const history = this.history(learnerId, definition.objectiveId);
          const current = getOwnedProgress(this.db, context, this.catalog.index.digest);
          const storedState = current.objectives.find((item) => item.objective_id === definition.objectiveId)?.state
            ?? 'not_started';
          if (typeof storedState !== 'string'
            || !['not_started', 'in_progress', 'practiced', 'mastered'].includes(storedState)) {
            throw new Error('ASSESSMENT_PROGRESS_STATE_INVALID');
          }
          const state = storedState as ObjectiveProgressState;
          const action = selectAdaptiveAction({ result: evaluation, currentState: state,
            scoredAttempts: history.length, distinctCorrectQuestions: new Set(history.filter((item) => item.correct)
              .map((item) => item.questionId)).size,
            hasApprovedHint: !!definition.hints?.some((item) => item.level === 1
              && (item.text.en || item.text.mr)),
            hasApprovedActivity: false });
          const feedback = selectFeedback(definition, session.requestedLanguage, evaluation, request.answer,
            action.action === 'provide_hint' ? 1 : undefined);
          const decision: AssessmentDecision = { evaluation, action: action.action,
            teachingIntent: action.intent, feedback: feedback.text,
            feedbackLanguage: feedback.language, languageFallback: feedback.fallback,
            ...(feedback.hint ? { hint: feedback.hint } : {}) };
          if (evaluation.kind === 'uncertain' || evaluation.kind === 'invalid') {
            throw new UnscoredAssessment({ kind: 'unscored', status: evaluation.kind, decision });
          }
          const nextEvidence: ScoredEvidence = { learnerId, objectiveId: definition.objectiveId,
            curriculumDigest: this.catalog.index.digest, assessmentRuleVersion: definition.ruleVersion,
            issueId: issue.issueId, questionId: request.questionId, correct: evaluation.kind === 'correct' };
          const mastery = deriveSyntheticMastery({ learnerId, objectiveId: definition.objectiveId,
            curriculumDigest: this.catalog.index.digest, currentState: state, history,
            next: nextEvidence, config: this.mastery });
          const progressEvent = mastery.nextState === state ? undefined
            : authorizeSyntheticProgressEvent(this.db, context, { sessionId, subjectId: definition.subjectId,
              objectiveId: definition.objectiveId, nextState: mastery.nextState,
              expectedRevision: current.revision, occurredAtMs: nowMs });
          const outcome = authorizeSyntheticAssessmentOutcome(this.db, context,
            this.catalog.questionCatalog(session.requestedLanguage), sessionId, request.questionId,
            request.answer, { correct: evaluation.kind === 'correct',
              feedbackCode: evaluation.kind === 'correct' ? 'synthetic-correct' : 'synthetic-incorrect',
              feedback: feedback.text, ...(feedback.hint ? { hintLevel: feedback.hint.level } : {}),
              ...(progressEvent ? { progressEvent } : {}) }, nowMs, request.questionIssueId);
          if (seal !== null) {
            const mapping = evaluation.kind === 'incorrect' ? evaluation.misconceptionId ?? null : null;
            if (typeof seal !== 'string' || !/^[a-f0-9]{64}$/.test(seal)
              || mapping !== (supportedMisconception(definition, request.answer)?.id ?? null)
              || (mapping !== null && !/^[A-Za-z0-9._-]{1,64}$/.test(mapping))) {
              throw Error('ASSESSMENT_ISSUE_MISMATCH');
            }
            decisions.set(outcome, Object.freeze({ seal, mapping }));
          }
          return outcome;
        });
      return { kind: 'graded', response };
    } catch (error) {
      if (error instanceof UnscoredAssessment) return error.result;
      throw error;
    }
  }

  private sessionLanguage(learnerId: string, sessionId: string): 'en' | 'mr' | 'mixed' {
    const row = this.db.prepare('SELECT requested_language FROM learning_sessions WHERE learner_id = ? AND session_id = ?')
      .get(learnerId, sessionId) as { requested_language: 'en' | 'mr' | 'mixed' } | undefined;
    if (!row) throw new Error('ASSESSMENT_SESSION_NOT_FOUND');
    return row.requested_language;
  }

  private history(learnerId: string, objectiveId: string): ScoredEvidence[] {
    const rows = this.db.prepare(`SELECT a.issue_id, q.question_id, a.correct, ordering.sequence
      FROM assessment_attempts a JOIN question_issues q
        ON q.learner_id = a.learner_id AND q.session_id = a.session_id AND q.issue_id = a.issue_id
      JOIN assessment_attempt_order ordering ON ordering.attempt_id = a.attempt_id
      WHERE a.learner_id = ? AND q.objective_id = ? AND q.curriculum_digest = ?
        AND a.assessment_rule_version = ? AND q.assessment_rule_version = ?
      ORDER BY ordering.sequence`)
      .all(learnerId, objectiveId, this.catalog.index.digest,
        this.mastery.assessmentRuleVersion, this.mastery.assessmentRuleVersion) as
      Array<{ issue_id: string; question_id: QuestionId; correct: number; sequence: number }>;
    return rows.map((row) => ({ learnerId, objectiveId, curriculumDigest: this.catalog.index.digest,
      assessmentRuleVersion: this.mastery.assessmentRuleVersion, issueId: row.issue_id,
      questionId: row.question_id, correct: row.correct === 1, sequence: row.sequence }));
  }
}
