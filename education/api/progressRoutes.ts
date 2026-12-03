import { Router } from 'express';
import type { GetProgressResponse, ObjectiveId, ObjectiveProgressState, SubjectId } from '../../shared/education/contracts.v1';
import { getOwnedProgress } from '../storage/progressRepo';
import type { EducationApiServices } from './types';
import { learnerFor } from './context';
import { fail } from './errors';
import { identifier, query } from './validation';

export function progressRoutes(services: EducationApiServices): Router {
  const router = Router();
  router.get('/progress', (req, res, next) => { try {
    const params = query(req, ['subjectId']);
    const subjectId = params.has('subjectId') ? identifier(params.get('subjectId'), 'subject') as SubjectId : undefined;
    if (subjectId && !services.curriculum.subjects.some((item) => item.subjectId === subjectId)) {
      fail(404, 'UNKNOWN_ID', 'Resource unavailable.');
    }
    const db = services.db;
    if (db.isTransaction) fail(503, 'SERVICE_UNAVAILABLE', 'Progress is unavailable.');
    db.execTrusted('BEGIN');
    try {
      const stored = getOwnedProgress(db, learnerFor(req), services.index.digest);
      const permitted = new Set(services.curriculum.objectives.filter((objective) => {
        const topic = services.curriculum.topics.find((item) => item.topicId === objective.topicId);
        const chapter = services.curriculum.chapters.find((item) => item.chapterId === topic?.chapterId);
        return topic && chapter && (!subjectId || chapter.subjectId === subjectId);
      }).map((item) => item.objectiveId));
      const all = new Set(services.curriculum.objectives.map((item) => item.objectiveId));
      const objectives = stored.objectives.flatMap((row) => {
        const objectiveId = row.objective_id as ObjectiveId;
        if (!all.has(objectiveId) || row.curriculum_package_id !== services.index.packageId
          || row.curriculum_content_version !== services.index.contentVersion
          || !['not_started', 'in_progress', 'practiced', 'mastered'].includes(row.state as string)) {
          fail(503, 'SERVICE_UNAVAILABLE', 'Progress is unavailable.');
        }
        return permitted.has(objectiveId) ? [{ objectiveId, state: row.state as ObjectiveProgressState }] : [];
      });
      const response: GetProgressResponse = { revision: stored.revision, objectives,
        unlockedActivityIds: [] };
      db.execTrusted('COMMIT');
      res.json(response);
    } catch (error) { if (db.isTransaction) db.execTrusted('ROLLBACK'); throw error; }
  } catch (error) { next(error); } });
  return router;
}
