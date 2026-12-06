import type { CatalogId, CatalogKind, CurriculumReference, GetCatalogRequest, GetCatalogResponse,
  GetChapterRequest, GetChapterResponse, GetTopicRequest, GetTopicResponse } from '../../../shared/education/contracts.v1';

export const readMessages = {
  access: 'Access was denied. Reopen the student application.',
  unavailable: 'The educational catalog is unavailable in this launch.',
  missing: 'This curriculum item is no longer available. Go back to choose another.',
  invalid: 'This curriculum item could not be read.',
  network: 'The student backend could not be reached.',
  timeout: 'The request took too long.',
  cancelled: 'The request was cancelled.',
  server: 'The student backend could not complete this request.',
};

export class ReadError extends Error {
  constructor(readonly kind: keyof typeof readMessages) { super(readMessages[kind]); }
}

function record(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function id<K extends CatalogKind>(value: unknown, kind: K): value is CatalogId<K> {
  if (typeof value !== 'string' || value.length > 160) return false;
  const parts = value.split(':');
  return parts.length === 3 && parts[1] === kind
    && [parts[0], parts[2]].every(part => part.length > 0 && !/[^A-Za-z0-9_-]/.test(part));
}

function catalog(v: unknown): v is GetCatalogResponse {
  return record(v) && Array.isArray(v.subjects) && v.subjects.every(s => record(s)
    && id(s.subjectId, 'subject') && typeof s.label === 'string' && Array.isArray(s.chapters)
    && s.chapters.every(c => record(c) && id(c.chapterId, 'chapter') && typeof c.label === 'string'));
}

function chapter(v: unknown): v is GetChapterResponse {
  return record(v) && id(v.chapterId, 'chapter') && id(v.subjectId, 'subject') && typeof v.title === 'string'
    && Array.isArray(v.topics) && v.topics.every(t => record(t) && id(t.topicId, 'topic')
      && typeof t.title === 'string' && Array.isArray(t.objectiveIds) && t.objectiveIds.every(o => id(o, 'objective')));
}

function reference(v: unknown): v is CurriculumReference {
  return record(v) && id(v.referenceId, 'reference') && id(v.chapterId, 'chapter')
    && record(v.source) && typeof v.source.title === 'string' && typeof v.source.edition === 'string'
    && (v.source.sourceKind === 'textbook' || v.source.sourceKind === 'other')
    && (v.source.publisher === undefined || typeof v.source.publisher === 'string')
    && record(v.location) && (typeof v.location.page === 'string' || typeof v.location.section === 'string')
    && (v.location.page === undefined || typeof v.location.page === 'string')
    && (v.location.section === undefined || typeof v.location.section === 'string')
    && (v.verificationStatus === 'synthetic' || (v.verificationStatus === 'verified'
      && typeof v.reviewedAt === 'string' && v.reviewedByRole === 'curriculum_reviewer'));
}

function topic(v: unknown): v is GetTopicResponse {
  return record(v) && id(v.topicId, 'topic') && id(v.chapterId, 'chapter') && typeof v.title === 'string'
    && Array.isArray(v.concepts) && v.concepts.every(c => record(c) && c.topicId === v.topicId
      && id(c.conceptId, 'concept') && typeof c.label === 'string')
    && Array.isArray(v.objectives) && v.objectives.every(o => record(o) && o.topicId === v.topicId
      && id(o.objectiveId, 'objective') && typeof o.description === 'string')
    && Array.isArray(v.lessonIds) && v.lessonIds.every(l => id(l, 'lesson'))
    && Array.isArray(v.references) && v.references.every(r => reference(r) && r.chapterId === v.chapterId);
}

export function createEducationClient(capability: string, lifetime: AbortSignal) {
  async function read<T>(path: string, validate: (v: unknown) => v is T, caller: AbortSignal): Promise<T> {
    const deadline = new AbortController();
    const timer = setTimeout(() => deadline.abort(), 5000);
    const signal = AbortSignal.any([deadline.signal, caller, lifetime]);
    try {
      signal.throwIfAborted();
      const response = await fetch('/api/education/v1/' + path, {
        method: 'GET', mode: 'same-origin', redirect: 'error', cache: 'no-store',
        headers: { 'x-myra-student-launch': capability }, signal,
      });
      if (response.status === 401 || response.status === 403) throw new ReadError('access');
      if (response.status === 400) throw new ReadError('invalid');
      if (response.status === 504) throw new ReadError('timeout');
      if (response.status === 503) throw new ReadError('unavailable');
      if (response.status === 404) {
        const error: unknown = await response.json().catch(() => null);
        const missing = record(error) && record(error.error) && error.error.code === 'UNKNOWN_ID';
        throw new ReadError(missing ? 'missing' : 'unavailable');
      }
      if (!response.ok) throw new ReadError('server');
      const body: unknown = await response.json().catch(() => { throw new ReadError('invalid'); });
      signal.throwIfAborted();
      if (!validate(body)) throw new ReadError('invalid');
      return body;
    } catch (error) {
      if (caller.aborted || lifetime.aborted) throw new ReadError('cancelled');
      if (deadline.signal.aborted) throw new ReadError('timeout');
      throw error instanceof ReadError ? error : new ReadError('network');
    } finally {
      clearTimeout(timer);
    }
  }

  // The student allowlist requires literal colon separators and URL-safe ID segments.
  return {
    async catalog({ language }: GetCatalogRequest, signal: AbortSignal) {
      if (language !== undefined && !['en', 'mr', 'mixed'].includes(language)) throw new ReadError('invalid');
      return read('catalog' + (language ? '?' + new URLSearchParams({ language }) : ''), catalog, signal);
    },
    async chapter({ chapterId }: GetChapterRequest, signal: AbortSignal) {
      if (!id(chapterId, 'chapter')) throw new ReadError('invalid');
      const data = await read('chapters/' + chapterId, chapter, signal);
      if (data.chapterId !== chapterId) throw new ReadError('invalid');
      return data;
    },
    async topic({ topicId }: GetTopicRequest, signal: AbortSignal) {
      if (!id(topicId, 'topic')) throw new ReadError('invalid');
      const data = await read('topics/' + topicId, topic, signal);
      if (data.topicId !== topicId) throw new ReadError('invalid');
      return data;
    },
  };
}
export type EducationClient = ReturnType<typeof createEducationClient>;
