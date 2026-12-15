import type { ChapterSummary, GetCatalogResponse, GetChapterResponse, SubjectSummary, TopicSummary } from '../../shared/education/contracts.v1';

export const destinations = ['Home', 'Subjects', 'Classroom', 'Practice', 'Activities', 'My Progress', 'Settings'] as const;
export type Destination = typeof destinations[number];
export type AvailableDestination = 'Home' | 'Subjects' | 'Classroom' | 'Practice' | 'Activities';

export const initialDestination: AvailableDestination = 'Home';

export function isAvailable(destination: string, established = false, activities = false): destination is AvailableDestination {
  return destination === 'Home' || destination === 'Subjects' || (established && (destination === 'Classroom' || destination === 'Practice'
    || (activities && destination === 'Activities')));
}

export function selectDestination(current: AvailableDestination, requested: string, established = false, activities = false): AvailableDestination {
  return isAvailable(requested, established, activities) ? requested : current;
}

export type CatalogPage =
  | { level: 'catalog' }
  | { level: 'subject'; subject: SubjectSummary }
  | { level: 'chapter'; subject: SubjectSummary; chapter: ChapterSummary }
  | { level: 'topic'; subject: SubjectSummary; chapter: ChapterSummary; topic: TopicSummary };

export function chooseSubject(data: GetCatalogResponse, id: string): CatalogPage | undefined {
  const subject = data.subjects.find(item => item.subjectId === id);
  if (subject) return { level: 'subject', subject };
}

export function chooseChapter(subject: SubjectSummary, id: string): CatalogPage | undefined {
  const chapter = subject.chapters.find(item => item.chapterId === id);
  if (chapter) return { level: 'chapter', subject, chapter };
}

export function chooseTopic(page: Extract<CatalogPage, { level: 'chapter' }>, data: GetChapterResponse, id: string): CatalogPage | undefined {
  if (data.subjectId !== page.subject.subjectId || data.chapterId !== page.chapter.chapterId) return;
  const topic = data.topics.find(item => item.topicId === id);
  if (topic) return { ...page, level: 'topic', topic };
}

export function catalogParent(page: CatalogPage): CatalogPage {
  if (page.level === 'topic') return { level: 'chapter', subject: page.subject, chapter: page.chapter };
  if (page.level === 'chapter') return { level: 'subject', subject: page.subject };
  return { level: 'catalog' };
}
