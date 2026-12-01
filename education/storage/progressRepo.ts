import type { ObjectiveId, ObjectiveProgressState, SubjectId } from '../../shared/education/contracts.v1';
import { CurriculumIndex } from '../curriculum/index';
import { requireAuthorizedLearner, type AuthorizedLearnerContext } from './identity';
import { getOwnedSession } from './sessionRepo';
import type { StudentDatabase } from './sqlite';
import { writeTransaction } from './transaction';

export class ProgressError extends Error {
  constructor(readonly code: 'INVALID_EVENT' | 'STALE_REVISION' | 'REVISION_OVERFLOW' | 'SESSION_NOT_ACTIVE') {
    super(code);
  }
}

const eventBrand: unique symbol = Symbol('backend-progress-event');
const issuedEvents = new WeakMap<object, { db: StudentDatabase; learnerId: string }>();

export interface SyntheticProgressEventData {
  sessionId: string;
  subjectId: SubjectId;
  objectiveId: ObjectiveId;
  nextState: ObjectiveProgressState;
  expectedRevision: number;
  occurredAtMs: number;
}
export interface SyntheticProgressEvent extends Readonly<SyntheticProgressEventData> {
  readonly source: 'synthetic_policy';
  readonly [eventBrand]: true;
}

/** Only backend code with an issued learner context can create this development policy event. */
export function authorizeSyntheticProgressEvent(db: StudentDatabase, context: AuthorizedLearnerContext,
  data: SyntheticProgressEventData): SyntheticProgressEvent {
  const learnerId = requireAuthorizedLearner(db, context);
  const event = Object.freeze({ ...data, source: 'synthetic_policy' as const, [eventBrand]: true as const });
  issuedEvents.set(event, { db, learnerId });
  return event;
}

export function applySyntheticProgressEvent(db: StudentDatabase, context: AuthorizedLearnerContext,
  index: CurriculumIndex, event: SyntheticProgressEvent): number {
  return writeTransaction(db, () => applySyntheticProgressEventInTransaction(db, context, index, event));
}

/** For an outer authoritative assessment/activity transaction; never starts or commits one. */
export function applySyntheticProgressEventInTransaction(db: StudentDatabase, context: AuthorizedLearnerContext,
  index: CurriculumIndex, event: SyntheticProgressEvent): number {
  if (!db.isTransaction) throw new ProgressError('INVALID_EVENT');
  const learnerId = requireAuthorizedLearner(db, context);
  const issuance = event && typeof event === 'object' ? issuedEvents.get(event) : undefined;
  if (issuance?.db !== db || issuance.learnerId !== learnerId || event.source !== 'synthetic_policy'
    || !['not_started', 'in_progress', 'practiced', 'mastered'].includes(event.nextState)
    || !Number.isSafeInteger(event.expectedRevision) || event.expectedRevision < 0
    || !Number.isSafeInteger(event.occurredAtMs) || event.occurredAtMs < 0) throw new ProgressError('INVALID_EVENT');
  const session = getOwnedSession(db, context, event.sessionId);
  if (session.state !== 'active' || event.occurredAtMs < session.startedAtMs || event.occurredAtMs >= session.expiresAtMs) {
    throw new ProgressError('SESSION_NOT_ACTIVE');
  }
  if (session.curriculumDigest !== index.digest || session.curriculumPackageId !== index.packageId
    || session.curriculumContentVersion !== index.contentVersion) throw new ProgressError('INVALID_EVENT');
  if (session.objectiveId !== null && session.objectiveId !== event.objectiveId) {
    throw new ProgressError('INVALID_EVENT');
  }
  index.scope({ subjectId: event.subjectId, chapterId: session.chapterId,
    topicId: session.topicId, objectiveId: event.objectiveId });
  const row = db.prepare('SELECT revision FROM learner_revisions WHERE learner_id = ?').get(learnerId);
  const revision = Number(row?.revision);
  if (!Number.isSafeInteger(revision) || revision < 0) throw new ProgressError('INVALID_EVENT');
  if (revision !== event.expectedRevision) throw new ProgressError('STALE_REVISION');
  if (revision === Number.MAX_SAFE_INTEGER) throw new ProgressError('REVISION_OVERFLOW');
  const next = revision + 1;
  db.prepare('UPDATE learner_revisions SET revision = ? WHERE learner_id = ?').run(next, learnerId);
  db.prepare(`INSERT INTO objective_progress(learner_id, objective_id, curriculum_package_id,
    curriculum_content_version, curriculum_digest, state, last_revision, updated_at_ms)
    VALUES (?, ?, ?, ?, ?, ?, ?, ?)
    ON CONFLICT(learner_id, objective_id, curriculum_digest) DO UPDATE SET
    curriculum_package_id = excluded.curriculum_package_id,
    curriculum_content_version = excluded.curriculum_content_version,
    state = excluded.state, last_revision = excluded.last_revision, updated_at_ms = excluded.updated_at_ms`)
    .run(learnerId, event.objectiveId, index.packageId, index.contentVersion, index.digest,
      event.nextState, next, event.occurredAtMs);
  return next;
}

export function getOwnedProgress(db: StudentDatabase, context: AuthorizedLearnerContext, curriculumDigest: string) {
  const learnerId = requireAuthorizedLearner(db, context);
  if (!/^[a-f0-9]{64}$/.test(curriculumDigest)) throw new ProgressError('INVALID_EVENT');
  const revision = Number(db.prepare('SELECT revision FROM learner_revisions WHERE learner_id = ?').get(learnerId)?.revision);
  if (!Number.isSafeInteger(revision) || revision < 0) throw new ProgressError('INVALID_EVENT');
  const objectives = db.prepare(`SELECT objective_id, state, curriculum_package_id, curriculum_content_version,
    curriculum_digest, last_revision, updated_at_ms FROM objective_progress
    WHERE learner_id = ? AND curriculum_digest = ? ORDER BY objective_id`).all(learnerId, curriculumDigest);
  return { revision, objectives };
}
