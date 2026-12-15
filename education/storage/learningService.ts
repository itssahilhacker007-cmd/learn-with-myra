import { reserveCommand, revalidateLease, advance, failLease, type Lease, type InstructionRequest } from '../instruction/commandRepo';
import { contentSeal, recordExposure } from '../instruction/exposureRepo';
import { safeFallback } from '../teaching/policy';
import { randomUUID } from 'node:crypto';
import type { ActivityId, CompleteActivityRequest, CompleteActivityResponse, EducationApiError,
  QuestionDelivery, QuestionId, StartActivityResponse, SubmitAnswerRequest, SubmitAnswerResponse,
  TeachingResponse, VerifiedCurriculumReference } from '../../shared/education/contracts.v1';
import { CurriculumIndex } from '../curriculum/index';
import type { BackendTeachingContext } from '../curriculum/types';
import type { TeachingRequest } from '../teaching/types';
import { completeActivityInTransaction, isCompleteActivityResponse, startActivity,
  type ActivityCatalog, type SyntheticActivityOutcome } from './activityRepo';
import { assessmentProtectionSnapshot, sameProtectionSnapshot } from './assessmentProtection';
import { isSubmitAnswerResponse, issueIdForTrustedOutcome, recordAssessmentInTransaction,
  type SyntheticAssessmentOutcome } from './assessmentRepo';
import { requireAuthorizedLearner, type AuthorizedLearnerContext } from './identity';
import { finishInTransaction, reserveInTransaction, type LedgerConfig,
  type LedgerKey, type Reservation } from './idempotencyRepo';
import { issueQuestion, type QuestionCatalog, requireActiveCurriculumSession } from './questionRepo';
import type { StudentDatabase } from './sqlite';
import { writeTransaction } from './transaction';

export class LearningServiceError extends Error {
  constructor(readonly code: 'BUSY' | 'INFERENCE_FAILED' | 'INVALID_TEACHING_RESPONSE') { super(code); }
}

interface InstructionDelivery {
  command: import('../instruction/commandRepo').PublicCommand;
  authorize(now: number): void;
  project(now: number): void;
}

type TeachingLedgerResponse = TeachingResponse | EducationApiError;
type Teacher = { teach(input: { backend: BackendTeachingContext; request: TeachingRequest; signal?: AbortSignal }):
  Promise<{ response: TeachingResponse }> };
type TeachingPolicy = Pick<BackendTeachingContext,
  'subjectId' | 'learning' | 'assessment' | 'assetCandidates' | 'activityCandidates'>;

function isEducationError(value: unknown): value is EducationApiError {
  if (!value || typeof value !== 'object') return false;
  if (Object.keys(value).some((key) => key !== 'error')) return false;
  const error = (value as Record<string, unknown>).error;
  return !!error && typeof error === 'object'
    && Object.keys(error).every((key) => ['code', 'message'].includes(key))
    && ['SERVICE_UNAVAILABLE', 'TIMEOUT'].includes((error as Record<string, unknown>).code as string)
    && typeof (error as Record<string, unknown>).message === 'string'
    && ((error as { message: string }).message.length <= 300);
}

function isVerifiedRef(value: unknown): boolean {
  if (!value || typeof value !== 'object') return false;
  const ref = value as Record<string, unknown>;
  if (Object.keys(ref).some((key) => !['referenceId', 'chapterId', 'source', 'location',
    'verificationStatus', 'reviewedAt', 'reviewedByRole'].includes(key))
    || ref.verificationStatus !== 'verified' || ref.reviewedByRole !== 'curriculum_reviewer'
    || typeof ref.reviewedAt !== 'string' || !ref.reviewedAt
    || typeof ref.referenceId !== 'string' || !/^[^:\s]+:reference:[^\s]+$/.test(ref.referenceId)
    || typeof ref.chapterId !== 'string' || !/^[^:\s]+:chapter:[^\s]+$/.test(ref.chapterId)
    || !ref.source || typeof ref.source !== 'object' || !ref.location || typeof ref.location !== 'object') return false;
  const source = ref.source as Record<string, unknown>;
  const location = ref.location as Record<string, unknown>;
  return Object.keys(source).every((key) => ['title', 'edition', 'publisher', 'sourceKind'].includes(key))
    && typeof source.title === 'string' && !!source.title && typeof source.edition === 'string'
    && !!source.edition && (source.publisher === undefined || typeof source.publisher === 'string')
    && ['textbook', 'other'].includes(source.sourceKind as string)
    && Object.keys(location).every((key) => ['page', 'section'].includes(key))
    && (typeof location.page === 'string' || typeof location.section === 'string');
}

export function isTeachingResponse(value: unknown): value is TeachingResponse {
  if (!value || typeof value !== 'object') return false;
  const item = value as Record<string, unknown>;
  if (Object.keys(item).some((key) => !['schemaVersion', 'sessionId', 'turnId', 'topicId',
    'requestedLanguage', 'responseLanguage', 'languageFallback', 'intent', 'state', 'explanation',
    'explanationReview', 'hint', 'followUp', 'recommendedAssetId', 'recommendedActivityId',
    'verifiedRefs'].includes(key))) return false;
  const hint = item.hint as Record<string, unknown> | undefined;
  const followUp = item.followUp as Record<string, unknown> | undefined;
  return item.schemaVersion === 1 && typeof item.sessionId === 'string' && /^session:[0-9a-f-]{36}$/i.test(item.sessionId)
    && typeof item.turnId === 'string' && /^turn:[0-9a-f-]{36}$/i.test(item.turnId)
    && typeof item.topicId === 'string' && /^[^:\s]+:topic:[^\s]+$/.test(item.topicId)
    && ['en', 'mr', 'mixed'].includes(item.requestedLanguage as string)
    && ['en', 'mr', 'mixed'].includes(item.responseLanguage as string)
    && typeof item.languageFallback === 'boolean'
    && ['explain', 'hint', 'check', 'redirect'].includes(item.intent as string)
    && ['ready', 'uncertain', 'content_unavailable'].includes(item.state as string)
    && typeof item.explanation === 'string' && item.explanation.length > 0 && item.explanation.length <= 8_000
    && ['unreviewed_ai', 'reviewed', 'system_fallback'].includes(item.explanationReview as string)
    && (hint === undefined || (!!hint && typeof hint === 'object'
      && Object.keys(hint).every((key) => ['level', 'text'].includes(key))
      && [1, 2, 3].includes(hint.level as number) && typeof hint.text === 'string'
      && !!hint.text && hint.text.length <= 2_000))
    && (followUp === undefined || (!!followUp && typeof followUp === 'object'
      && Object.keys(followUp).every((key) => ['questionId', 'prompt'].includes(key))
      && (followUp.questionId === undefined || (typeof followUp.questionId === 'string'
        && /^[^:\s]+:question:[^\s]+$/.test(followUp.questionId)))
      && typeof followUp.prompt === 'string' && !!followUp.prompt && followUp.prompt.length <= 700))
    && (item.recommendedAssetId === undefined || item.recommendedAssetId === null
      || (typeof item.recommendedAssetId === 'string'
        && /^[^:\s]+:asset:[^\s]+$/.test(item.recommendedAssetId)))
    && (item.recommendedActivityId === undefined || item.recommendedActivityId === null
      || (typeof item.recommendedActivityId === 'string'
        && /^[^:\s]+:activity:[^\s]+$/.test(item.recommendedActivityId)))
    && Array.isArray(item.verifiedRefs) && item.verifiedRefs.length <= 4
    && item.verifiedRefs.every(isVerifiedRef);
}
function isTeachingLedgerResponse(value: unknown): value is TeachingLedgerResponse {
  return isTeachingResponse(value) || isEducationError(value);
}

function referencesBelongToIndex(index: CurriculumIndex, topicId: string,
  refs: readonly VerifiedCurriculumReference[]): boolean {
  const records = index.recordsFor('topic', topicId);
  return refs.every((ref) => records.some((record) => {
    if (record.verificationStatus !== 'verified' || record.referenceId !== ref.referenceId
      || !record.review || record.review.reviewedAt !== ref.reviewedAt) return false;
    const source = index.source(record.sourceId);
    return !!source && source.chapterId === ref.chapterId && source.title === ref.source.title
      && source.edition === ref.source.edition && source.sourceKind === ref.source.sourceKind
      && (source.publisher ?? null) === (ref.source.publisher ?? null)
      && (source.location.page ?? null) === (ref.location.page ?? null)
      && (source.location.section ?? null) === (ref.location.section ?? null);
  }));
}

async function generateBeforeDeadline(teacher:Teacher,backend:BackendTeachingContext,request:TeachingRequest,outer?:AbortSignal) {
  const deadline=AbortSignal.timeout(30_000);
  const signal=outer ? AbortSignal.any([outer,deadline]) : deadline;
  signal.throwIfAborted();
  let onAbort:()=>void = ()=>{};
  const cancelled=new Promise<never>((_,reject)=>{
    onAbort=()=>reject(new LearningServiceError('INFERENCE_FAILED'));
    signal.addEventListener('abort',onAbort,{once:true});
  });
  try { return await Promise.race([teacher.teach({backend,request,signal}),cancelled]); }
  finally { signal.removeEventListener('abort',onAbort); }
}

/** Internal synchronous orchestration and short inference reservation/finalization. */
export class LearningService {
  constructor(private readonly db: StudentDatabase, private readonly ledger: LedgerConfig,
    private readonly clock: () => number, private readonly turns?: import('../voice/turnRegistry').TurnRegistry) {}

  issueAuthorizedQuestion(context: AuthorizedLearnerContext, catalog: QuestionCatalog,
    sessionId: string, questionId: QuestionId, ttlMs: number): QuestionDelivery {
    return issueQuestion(this.db, context, catalog, sessionId, questionId, this.clock(), ttlMs);
  }

  startAuthorizedActivity(context: AuthorizedLearnerContext, catalog: ActivityCatalog,
    sessionId: string, activityId: ActivityId): StartActivityResponse {
    return startActivity(this.db, context, catalog, sessionId, activityId, this.clock());
  }

  recordValidatedAnswer(context: AuthorizedLearnerContext, catalog: QuestionCatalog, sessionId: string,
    request: Omit<SubmitAnswerRequest, 'questionIssueId'>, outcome: SyntheticAssessmentOutcome): SubmitAnswerResponse {
    return this.recordAssessedAnswer(context, catalog, sessionId,
      { ...request, questionIssueId: issueIdForTrustedOutcome(this.db, context, outcome) }, () => outcome);
  }

  /** Runs a trusted, synchronous assessment decision only for a new idempotency reservation. */
  recordAssessedAnswer(context: AuthorizedLearnerContext, catalog: QuestionCatalog, sessionId: string,
    request: SubmitAnswerRequest, decide: (nowMs: number) => SyntheticAssessmentOutcome): SubmitAnswerResponse {
    const key: LedgerKey = { operation: 'assessment_answer', resourceId: sessionId,
      clientRequestId: request.clientRequestId };
    return writeTransaction(this.db, () => {
      const nowMs = this.clock();
      const reservation = reserveInTransaction(this.db, context, this.ledger, key,
        { questionId: request.questionId, questionIssueId: request.questionIssueId, answer: request.answer },
        nowMs, isSubmitAnswerResponse);
      if (reservation.kind === 'busy') throw new LearningServiceError('BUSY');
      if (reservation.kind === 'replay') return reservation.response;
      const outcome = decide(nowMs);
      const response = recordAssessmentInTransaction(this.db, context, catalog, sessionId,
        request.questionId, request.questionIssueId, request.answer, outcome, nowMs);
      finishInTransaction(this.db, context, this.ledger, key, reservation.leaseToken,
        nowMs, 200, response, isSubmitAnswerResponse);
      return response;
    });
  }

  recordActivityCompletion(context: AuthorizedLearnerContext, catalog: ActivityCatalog, runId: string,
    request: CompleteActivityRequest, outcome: SyntheticActivityOutcome): CompleteActivityResponse {
    return this.recordEvaluatedActivity(context, catalog, runId, request, () => outcome);
  }

  /** The trusted outcome is created only after a fresh reservation; committed retries bypass reauthorization. */
  recordEvaluatedActivity(context: AuthorizedLearnerContext, catalog: ActivityCatalog, runId: string,
    request: CompleteActivityRequest, decide: (nowMs: number) => SyntheticActivityOutcome): CompleteActivityResponse {
    const key: LedgerKey = { operation: 'activity_complete', resourceId: runId,
      clientRequestId: request.clientRequestId };
    return writeTransaction(this.db, () => {
      const nowMs = this.clock();
      const reservation = reserveInTransaction(this.db, context, this.ledger, key,
        { completion: request.completion, responses: request.responses }, nowMs, isCompleteActivityResponse);
      if (reservation.kind === 'busy') throw new LearningServiceError('BUSY');
      if (reservation.kind === 'replay') return reservation.response;
      const outcome = decide(nowMs);
      const response = completeActivityInTransaction(this.db, context, catalog, runId, request, outcome, nowMs);
      finishInTransaction(this.db, context, this.ledger, key, reservation.leaseToken,
        nowMs, 200, response, isCompleteActivityResponse);
      return response;
    });
  }

  async handleTeachingMessage(context: AuthorizedLearnerContext, index: CurriculumIndex, teacher: Teacher,
    sessionId: string, clientRequestId: string, request: TeachingRequest,
    policy: TeachingPolicy, signal?: AbortSignal): Promise<TeachingResponse> {
    if (clientRequestId.startsWith('instr:')) throw new LearningServiceError('INVALID_TEACHING_RESPONSE');
    return this.runTeaching(context,index,teacher,sessionId,clientRequestId,request,policy,signal);
  }

  handleInstructionTeaching(context: AuthorizedLearnerContext, index: CurriculumIndex, teacher: Teacher,
    sessionId:string, command:InstructionRequest, request:TeachingRequest, policy:TeachingPolicy, signal?:AbortSignal, delivery?: InstructionDelivery) {
    if (!['explain','doubt','reply'].includes(command.kind) || request.objectiveId!==command.objective
      || policy.assessment.protected || policy.assetCandidates.length || policy.activityCandidates.length) {
      throw new LearningServiceError('INVALID_TEACHING_RESPONSE');
    }
    return this.runTeaching(context,index,teacher,sessionId,command.requestId,structuredClone(request),
      structuredClone(policy),signal,structuredClone(command),delivery);
  }

  private async runTeaching(context: AuthorizedLearnerContext, index: CurriculumIndex, teacher: Teacher,
    sessionId:string, clientRequestId:string, request:TeachingRequest, policy:TeachingPolicy,
    signal?:AbortSignal, instruction?:InstructionRequest, delivery?: InstructionDelivery):Promise<TeachingResponse> {
    const environment=(now:number)=>({db:this.db,owner:context,index,sessionId,now,publicCommand:delivery?.command});
    let lease:Lease|undefined;
    if (typeof request.studentMessage !== 'string' || !request.studentMessage.trim()
      || request.studentMessage.length > 2_000) throw new LearningServiceError('INVALID_TEACHING_RESPONSE');
    const key: LedgerKey = { operation: 'teaching_message', resourceId: sessionId, clientRequestId };
    const payload = { message: request.studentMessage, purpose: request.purpose,
      conceptId: request.conceptId ?? null, objectiveId: request.objectiveId ?? null, scope: request.scope };
    const { reservation, initialProtection, initialPolicyProtected } = writeTransaction(this.db, () => {
      const nowMs = this.clock();
      if (instruction) {
        delivery?.authorize(nowMs);
        const command=reserveCommand(environment(nowMs),this.ledger,instruction,payload,true,contentSeal('teaching-policy',policy));
        if (command.kind==='replay') {
          if (command.display.kind!=='teaching') throw new LearningServiceError('BUSY');
          return {reservation:{kind:'replay' as const,status:200,response:command.display.response},
            initialProtection:assessmentProtectionSnapshot(this.db,context,nowMs),initialPolicyProtected:false};
        }
        const current=this.db.prepare('SELECT stage FROM instruction_sessions WHERE learner_id=? AND session_id=?').get(context.learnerId,sessionId);
        if (current?.stage==='check' || current?.stage==='detour') throw new LearningServiceError('BUSY');
        lease=command.lease;
        key.clientRequestId=lease.teachingKey!;
      }
      const policyProtected = policy.assessment.protected;
      if (typeof policyProtected !== 'boolean') throw new LearningServiceError('INVALID_TEACHING_RESPONSE');
      const protection = assessmentProtectionSnapshot(this.db, context, nowMs);
      const value = reserveInTransaction(this.db, context, this.ledger, key, payload,
        nowMs, isTeachingLedgerResponse,lease?.token);
      if (instruction && value.kind!=='reserved') throw new LearningServiceError('BUSY');
      if (value.kind === 'replay' && (policyProtected || protection.activeIds.length > 0
        || (value.status < 400 && value.unrestrictedEpoch !== protection.epoch))) {
        throw new LearningServiceError('INVALID_TEACHING_RESPONSE');
      }
      if (value.kind !== 'busy') {
        const session = requireActiveCurriculumSession(this.db, context, sessionId, index, nowMs);
        index.scope({ subjectId: policy.subjectId, chapterId: session.chapterId,
          topicId: session.topicId, conceptId: request.conceptId, objectiveId: request.objectiveId });
        if (session.objectiveId !== null && request.objectiveId !== undefined
          && session.objectiveId !== request.objectiveId) throw new LearningServiceError('INVALID_TEACHING_RESPONSE');
      }
      return { reservation: value, initialProtection: protection, initialPolicyProtected: policyProtected };
    });
    if (reservation.kind === 'busy') throw new LearningServiceError('BUSY');
    if (reservation.kind === 'replay') {
      if (reservation.status >= 400 || !isTeachingResponse(reservation.response)) {
        throw new LearningServiceError('INFERENCE_FAILED');
      }
      return reservation.response;
    }
    let generating = false;
    try {
      const session = requireActiveCurriculumSession(this.db, context, sessionId, index, this.clock());
      const turnId = `turn:${randomUUID()}` as const;
      const backend: BackendTeachingContext = {
        ...policy, assessment: { protected: initialPolicyProtected || initialProtection.activeIds.length > 0 },
        chapterId: session.chapterId, turnId,
        session: { sessionId: session.sessionId as BackendTeachingContext['session']['sessionId'],
          topicId: session.topicId, requestedLanguage: session.requestedLanguage,
          state: session.state, startedAt: new Date(session.startedAtMs).toISOString() },
      };
      // Every external or asynchronous operation runs after the reservation commits.
      if (this.db.isTransaction) throw new LearningServiceError('INFERENCE_FAILED');
      generating = true;
      const result = instruction
        ? await generateBeforeDeadline(teacher, backend, request, signal)
        : await teacher.teach({ backend, request, signal });
      if (signal?.aborted) throw new LearningServiceError('INFERENCE_FAILED');
      const response = result.response;
      // The existing engine also returns a safe uncertainty template on provider failure.
      // Such a template cannot stand in for a successfully generated instructional step.
      if (delivery && response?.state === 'content_unavailable') throw Error('CONTENT_UNAVAILABLE');
      if (delivery && (response?.explanationReview === 'reviewed'
        || (response?.explanationReview === 'system_fallback'
          && response.explanation === safeFallback(session.requestedLanguage, 'uncertain').text))) {
        throw new LearningServiceError('INFERENCE_FAILED');
      }
      if (!isTeachingResponse(response) || response.sessionId !== sessionId || response.turnId !== turnId
        || response.topicId !== session.topicId || response.requestedLanguage !== session.requestedLanguage
        || ((index.trust === 'synthetic' || backend.assessment.protected) && response.verifiedRefs.length !== 0)
        || (instruction && (response.recommendedAssetId || response.recommendedActivityId))
        || !referencesBelongToIndex(index, session.topicId, response.verifiedRefs)) {
        throw new LearningServiceError('INVALID_TEACHING_RESPONSE');
      }
      generating = false;
      writeTransaction(this.db, () => {
        if (signal?.aborted) throw new LearningServiceError('INFERENCE_FAILED');
        const nowMs = this.clock();
        requireActiveCurriculumSession(this.db, context, sessionId, index, nowMs);
        const currentProtection = assessmentProtectionSnapshot(this.db, context, nowMs);
        if (policy.assessment.protected !== initialPolicyProtected
          || !sameProtectionSnapshot(initialProtection, currentProtection)) {
          throw new LearningServiceError(delivery ? 'BUSY' : 'INVALID_TEACHING_RESPONSE');
        }
        if (lease) revalidateLease(environment(nowMs),this.ledger,lease,contentSeal('teaching-policy',policy));
        finishInTransaction(this.db, context, this.ledger, key, reservation.leaseToken,
          nowMs, 200, response, isTeachingLedgerResponse, {
            epoch: currentProtection.epoch, unrestricted: !initialPolicyProtected && currentProtection.activeIds.length === 0,
          },lease?.token);
        if (lease) {
          const state = this.db.prepare('SELECT assistance_depth FROM instruction_sessions WHERE learner_id=? AND session_id=?')
            .get(context.learnerId, sessionId);
          advance(environment(nowMs),lease,{stage:'explain',depth:Number(state?.assistance_depth ?? 0),
            locator:{kind:'teaching',turnId:response.turnId}});
          delivery?.project(nowMs);
        }
        recordExposure(this.db,context.learnerId,request.objectiveId??session.objectiveId,index.digest,'unknown',nowMs);
      });
      try { if (!initialPolicyProtected) this.turns?.record(context.learnerId,response,initialProtection); }
      catch { /* Optional speech availability cannot change a committed teaching result. */ }
      return response;
    } catch (error) {
      const message = error instanceof Error ? error.message : '';
      const timedOut = Boolean(signal?.aborted || (delivery && message === 'TIMEOUT'));
      let failureCode = 'SERVICE_UNAVAILABLE';
      if (delivery) {
        if (message === 'RESPONSE_TOO_LARGE' || message === 'CONTENT_UNAVAILABLE') failureCode = 'CONTENT_UNAVAILABLE';
        else if (message === 'BUSY' || message === 'STALE_LEASE' || message === 'Stale instruction lease') failureCode = 'BUSY';
        else if (message === 'Instruction dependencies changed') failureCode = 'IDEMPOTENCY_CONFLICT';
        else if (message === 'SESSION_NOT_ACTIVE') failureCode = 'SESSION_NOT_ACTIVE';
        else if (generating) failureCode = 'MODEL_UNAVAILABLE';
      }
      // Only the still-current lease may record a bounded terminal failure.
      const failure: EducationApiError = { error: { code: timedOut ? 'TIMEOUT' : 'SERVICE_UNAVAILABLE',
        message: 'The teaching response is unavailable. Please try again with a new request.' } };
      try {
        writeTransaction(this.db, () => {
          finishInTransaction(this.db, context, this.ledger, key,
          reservation.leaseToken, this.clock(), timedOut ? 504 : 503,
          failure, isTeachingLedgerResponse,undefined,lease?.token);
          if (lease) failLease(environment(this.clock()),lease,timedOut,failureCode);
        });
      } catch { /* Stale leases and revoked access cannot finalize. */ }
      if (delivery) throw Error(timedOut ? 'TIMEOUT' : failureCode);
      if (error instanceof LearningServiceError) throw error;
      throw new LearningServiceError('INFERENCE_FAILED');
    }
  }

  /** The explicit action contract has no client retry key; each invocation has an internal lease. */
  handleExplicitTeachingAction(context: AuthorizedLearnerContext, index: CurriculumIndex, teacher: Teacher,
    sessionId: string, request: TeachingRequest, policy: TeachingPolicy,
    signal?: AbortSignal): Promise<TeachingResponse> {
    return this.handleTeachingMessage(context, index, teacher, sessionId, randomUUID(), request, policy, signal);
  }
}
