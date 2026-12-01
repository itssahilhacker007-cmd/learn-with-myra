import { Router } from 'express';
import type { ChapterId, GetCatalogResponse, GetChapterResponse, GetTopicResponse,
  TopicId } from '../../shared/education/contracts.v1';
import type { EducationApiServices } from './types';
import { identifier, language, query } from './validation';
import { fail } from './errors';

export function catalogRoutes(services: EducationApiServices): Router {
  const router = Router();
  const pkg = services.curriculum;
  router.get('/catalog', (req, res, next) => { try {
    const params = query(req, ['language']);
    if (params.has('language')) language(params.get('language'));
    const result: GetCatalogResponse = { subjects: pkg.subjects.map((subject) => ({
      subjectId: subject.subjectId, label: subject.label,
      chapters: pkg.chapters.filter((chapter) => chapter.subjectId === subject.subjectId)
        .map((chapter) => ({ chapterId: chapter.chapterId, label: chapter.title })),
    })) };
    res.json(result);
  } catch (error) { next(error); } });
  router.get('/chapters/:chapterId', (req, res, next) => { try {
    query(req, []);
    const chapterId = identifier(req.params.chapterId, 'chapter') as ChapterId;
    const chapter = pkg.chapters.find((item) => item.chapterId === chapterId);
    if (!chapter) fail(404, 'UNKNOWN_ID', 'Resource unavailable.');
    const result: GetChapterResponse = { chapterId, subjectId: chapter.subjectId, title: chapter.title,
      topics: pkg.topics.filter((topic) => topic.chapterId === chapterId).map((topic) => ({
        topicId: topic.topicId, title: topic.title,
        objectiveIds: pkg.objectives.filter((objective) => objective.topicId === topic.topicId)
          .map((objective) => objective.objectiveId),
      })) };
    res.json(result);
  } catch (error) { next(error); } });
  router.get('/topics/:topicId', (req, res, next) => { try {
    query(req, []);
    const topicId = identifier(req.params.topicId, 'topic') as TopicId;
    const topic = pkg.topics.find((item) => item.topicId === topicId);
    if (!topic) fail(404, 'UNKNOWN_ID', 'Resource unavailable.');
    const result: GetTopicResponse = { topicId, chapterId: topic.chapterId, title: topic.title,
      concepts: pkg.concepts.filter((item) => item.topicId === topicId).map((item) => ({
        conceptId: item.conceptId, topicId: item.topicId, label: item.label })),
      objectives: pkg.objectives.filter((item) => item.topicId === topicId).map((item) => ({
        objectiveId: item.objectiveId, topicId: item.topicId, description: item.description })),
      lessonIds: [], references: [] };
    res.json(result);
  } catch (error) { next(error); } });
  return router;
}
