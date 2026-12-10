import type { ObjectiveId } from '../../shared/education/contracts.v1';
import type { StudentDatabase } from '../storage/sqlite';
import type { AuthorizedLearnerContext } from '../storage/identity';
import { requireActiveCurriculumSession } from '../storage/questionRepo';
import type { CurriculumIndex } from '../curriculum/index';

export function instructionalSession(db: StudentDatabase, owner: AuthorizedLearnerContext, index: CurriculumIndex,
  sessionId: string, objectiveId: ObjectiveId, nowMs: number) {
  const session = requireActiveCurriculumSession(db, owner, sessionId, index, nowMs);
  if ((session.objectiveId !== null && session.objectiveId !== objectiveId)
    || !index.objectivesFor(session.topicId).some(o => o.objectiveId === objectiveId)) throw Error('Unauthorized instructional objective');
  return session;
}
