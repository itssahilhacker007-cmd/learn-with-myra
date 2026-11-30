import { randomUUID } from 'node:crypto';
import type { ChapterId, Language, LessonId, ObjectiveId, SessionState, SubjectId, TopicId } from '../../shared/education/contracts.v1';
import { CurriculumIndex } from '../curriculum/index';
import { requireAuthorizedLearner, type AuthorizedLearnerContext } from './identity';
import type { StudentDatabase } from './sqlite';
import { writeTransaction } from './transaction';

export class SessionError extends Error {
  constructor(readonly code: 'INVALID_SESSION' | 'NOT_FOUND' | 'SESSION_NOT_ACTIVE') { super(code); }
}

export interface SessionCreation {
  subjectId: SubjectId;
  chapterId: ChapterId;
  topicId: TopicId;
  objectiveId?: ObjectiveId;
  lessonId?: LessonId;
  requestedLanguage: Language;
}
/** Backend-controlled catalog resolver, separate from request fields. */
export type LessonAuthorizer = (lessonId: LessonId, topicId: TopicId) => boolean;
export interface StoredSession {
  sessionId: string; learnerId: string; chapterId: ChapterId; topicId: TopicId;
  objectiveId: ObjectiveId | null; lessonId: LessonId | null;
  curriculumPackageId: string; curriculumContentVersion: string; curriculumDigest: string;
  requestedLanguage: Language; state: SessionState; startedAtMs: number; expiresAtMs: number; endedAtMs: number | null;
}

const SELECT_SESSION = `SELECT session_id, learner_id, chapter_id, topic_id, objective_id, lesson_id,
  curriculum_package_id, curriculum_content_version, curriculum_digest, requested_language, state,
  started_at_ms, expires_at_ms, ended_at_ms FROM learning_sessions WHERE learner_id = ? AND session_id = ?`;

function asSession(row: Record<string, unknown>): StoredSession {
  return { sessionId: row.session_id as string, learnerId: row.learner_id as string,
    chapterId: row.chapter_id as ChapterId, topicId: row.topic_id as TopicId,
    objectiveId: row.objective_id as ObjectiveId | null, lessonId: row.lesson_id as LessonId | null,
    curriculumPackageId: row.curriculum_package_id as string,
    curriculumContentVersion: row.curriculum_content_version as string, curriculumDigest: row.curriculum_digest as string,
    requestedLanguage: row.requested_language as Language, state: row.state as SessionState,
    startedAtMs: row.started_at_ms as number, expiresAtMs: row.expires_at_ms as number,
    endedAtMs: row.ended_at_ms as number | null };
}

export function createLearningSession(db: StudentDatabase, context: AuthorizedLearnerContext, index: CurriculumIndex,
  input: SessionCreation, nowMs: number, ttlMs: number, authorizeLesson?: LessonAuthorizer): StoredSession {
  const learnerId = requireAuthorizedLearner(db, context);
  if (!Number.isSafeInteger(nowMs) || nowMs < 0 || !Number.isSafeInteger(ttlMs) || ttlMs < 1
    || ttlMs > 86_400_000 || !Number.isSafeInteger(nowMs + ttlMs)
    || !['en', 'mr', 'mixed'].includes(input.requestedLanguage)) throw new SessionError('INVALID_SESSION');
  index.scope({ subjectId: input.subjectId, chapterId: input.chapterId,
    topicId: input.topicId, objectiveId: input.objectiveId });
  if (input.lessonId && (!/^[^:\s]+:lesson:[^\s]+$/.test(input.lessonId) || input.lessonId.length > 160
    || !authorizeLesson?.(input.lessonId, input.topicId))) throw new SessionError('INVALID_SESSION');
  const sessionId = `session:${randomUUID()}`;
  db.prepare(`INSERT INTO learning_sessions VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 'active', ?, ?, NULL)`)
    .run(sessionId, learnerId, input.chapterId, input.topicId, input.objectiveId ?? null, input.lessonId ?? null,
      index.packageId, index.contentVersion, index.digest, input.requestedLanguage, nowMs, nowMs + ttlMs);
  return getOwnedSession(db, context, sessionId);
}

export function getOwnedSession(db: StudentDatabase, context: AuthorizedLearnerContext, sessionId: string): StoredSession {
  const learnerId = requireAuthorizedLearner(db, context);
  const row = db.prepare(SELECT_SESSION).get(learnerId, sessionId);
  if (!row) throw new SessionError('NOT_FOUND');
  return asSession(row);
}

export function transitionSession(db: StudentDatabase, context: AuthorizedLearnerContext,
  sessionId: string, target: Exclude<SessionState, 'active'>, nowMs: number): StoredSession {
  if (!Number.isSafeInteger(nowMs) || nowMs < 0 || !['completed', 'expired', 'cancelled'].includes(target)) {
    throw new SessionError('INVALID_SESSION');
  }
  writeTransaction(db, () => {
    const current = getOwnedSession(db, context, sessionId);
    if (current.state !== 'active' || nowMs < current.startedAtMs
      || (target === 'expired' ? nowMs < current.expiresAtMs : nowMs >= current.expiresAtMs)) {
      throw new SessionError('SESSION_NOT_ACTIVE');
    }
    const result = db.prepare("UPDATE learning_sessions SET state = ?, ended_at_ms = ? WHERE learner_id = ? AND session_id = ? AND state = 'active'")
      .run(target, nowMs, current.learnerId, sessionId);
    if (result.changes !== 1) throw new SessionError('SESSION_NOT_ACTIVE');
  });
  return getOwnedSession(db, context, sessionId);
}

/** Backend startup recovery; no student request chooses the clock or learner set. */
export function expireOverdueSessions(db: StudentDatabase, nowMs: number): number {
  if (!Number.isSafeInteger(nowMs) || nowMs < 0) throw new SessionError('INVALID_SESSION');
  return Number(writeTransaction(db, () => db.prepare(`UPDATE learning_sessions
    SET state = 'expired', ended_at_ms = ? WHERE state = 'active' AND expires_at_ms <= ?`).run(nowMs, nowMs).changes));
}
