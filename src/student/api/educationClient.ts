import type { CatalogId, CatalogKind, CurriculumReference, GetCatalogRequest, GetCatalogResponse,
  GetChapterRequest, GetChapterResponse, GetTopicRequest, GetTopicResponse, StartSessionRequest, StartSessionResponse } from '../../../shared/education/contracts.v1';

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
  return parts.length === 3 && parts[2].length <= 120 && parts[1] === kind
    && [parts[0], parts[2]].every(part => part.length > 0 && !/[^A-Za-z0-9_-]/.test(part));
}

function text(value: unknown, max = Infinity): value is string {
  return typeof value === 'string' && value.length <= max && value.trim().length > 0
    && !/[\u0000-\u0008\u000B\u000C\u000E-\u001F]/u.test(value);
}

function reviewTime(value: unknown): boolean {
  return text(value, 40) && /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}(?:\.\d+)?Z$/.test(value)
    && Number.isFinite(Date.parse(value));
}

function catalog(v: unknown): v is GetCatalogResponse {
  return record(v) && Array.isArray(v.subjects) && v.subjects.every(s => record(s)
    && id(s.subjectId, 'subject') && text(s.label) && Array.isArray(s.chapters)
    && s.chapters.every(c => record(c) && id(c.chapterId, 'chapter') && text(c.label)));
}

function chapter(v: unknown): v is GetChapterResponse {
  return record(v) && id(v.chapterId, 'chapter') && id(v.subjectId, 'subject') && text(v.title)
    && Array.isArray(v.topics) && v.topics.every(t => record(t) && id(t.topicId, 'topic')
      && text(t.title) && Array.isArray(t.objectiveIds) && t.objectiveIds.every(o => id(o, 'objective')));
}

function reference(v: unknown): v is CurriculumReference {
  return record(v) && id(v.referenceId, 'reference') && id(v.chapterId, 'chapter')
    && record(v.source) && text(v.source.title, 160) && text(v.source.edition, 80)
    && (v.source.sourceKind === 'textbook' || v.source.sourceKind === 'other')
    && (v.source.publisher === undefined || text(v.source.publisher, 160))
    && record(v.location) && (v.location.page !== undefined || v.location.section !== undefined)
    && (v.location.page === undefined || text(v.location.page, 40))
    && (v.location.section === undefined || text(v.location.section, 100))
    && ((v.verificationStatus === 'synthetic' && v.reviewedAt === undefined && v.reviewedByRole === undefined) || (v.verificationStatus === 'verified'
      && reviewTime(v.reviewedAt) && v.reviewedByRole === 'curriculum_reviewer'));
}

function topic(v: unknown): v is GetTopicResponse {
  return record(v) && id(v.topicId, 'topic') && id(v.chapterId, 'chapter') && text(v.title)
    && Array.isArray(v.concepts) && v.concepts.every(c => record(c) && c.topicId === v.topicId
      && id(c.conceptId, 'concept') && text(c.label))
    && Array.isArray(v.objectives) && v.objectives.every(o => record(o) && o.topicId === v.topicId
      && id(o.objectiveId, 'objective') && text(o.description))
    && Array.isArray(v.lessonIds) && v.lessonIds.every(l => id(l, 'lesson'))
    && Array.isArray(v.references) && v.references.every(r => reference(r) && r.chapterId === v.chapterId);
}

export class SessionCreationError extends Error {
  constructor(readonly kind: 'local' | 'rejected' | 'unconfirmed') {
    super({
      local: 'The classroom request could not be sent.',
      rejected: 'The backend declined the classroom request.',
      unconfirmed: 'Session creation could not be confirmed. A session may already exist.',
    }[kind]);
  }
}

function createdSession(value: unknown, request: StartSessionRequest): value is StartSessionResponse {
  return record(value) && value.topicId === request.topicId && value.requestedLanguage === request.requestedLanguage
    && value.state === 'active' && typeof value.sessionId === 'string' && value.sessionId.length === 44
    && /^session:[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/.test(value.sessionId)
    && reviewTime(value.startedAt) && new Date(value.startedAt as string).toISOString() === value.startedAt;
}

function rejectedBeforeCreation(status: number, value: unknown) {
  if (!record(value) || !record(value.error) || !text(value.error.message)) return false;
  const code = value.error.code;
  // UNKNOWN_ID and learner errors can also originate from the read after INSERT.
  return ([400, 413, 415].includes(status) && code === 'INVALID_REQUEST')
    || ([401, 403].includes(status) && code === 'ACCESS_DENIED')
    || (status === 404 && code === 'NOT_FOUND')
    || (status === 503 && code === 'CONTENT_UNAVAILABLE');
}

export function createEducationClient(capability: string, lifetime: AbortSignal) {
  // Chapter and topic routes address immutable IDs without a parent segment.
  // Validate the whole response before recording any membership for this launch.
  const parents = new Map<string, string>();
  type Membership = [string, string][];
  function commitMembership(entries: Membership, signal: AbortSignal, expiresAt: number) {
    const seen = new Set<string>();
    for (const [child, parent] of entries) {
      if (seen.has(child) || (parents.has(child) && parents.get(child) !== parent)) throw new ReadError('invalid');
      seen.add(child);
    }
    // This check and the complete batch write are one synchronous completion point.
    signal.throwIfAborted();
    if (performance.now() >= expiresAt) throw new ReadError('timeout');
    for (const [child, parent] of entries) parents.set(child, parent);
  }

  async function fetchValidated<T>(path: string, validate: (v: unknown) => v is T, signal: AbortSignal): Promise<T> {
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
  }

  async function read<T>(path: string, validate: (v: unknown) => v is T, caller: AbortSignal,
    membership: (data: T) => Membership): Promise<T> {
    const deadline = new AbortController();
    const timeoutMs = 5000;
    const expiresAt = performance.now() + timeoutMs;
    const timer = setTimeout(() => deadline.abort(), timeoutMs);
    const signal = AbortSignal.any([deadline.signal, caller, lifetime]);
    try {
      signal.throwIfAborted();
      const data = await fetchValidated(path, validate, signal);
      signal.throwIfAborted();
      commitMembership(membership(data), signal, expiresAt);
      return data;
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
    async createSession(input: StartSessionRequest, caller: AbortSignal): Promise<StartSessionResponse> {
      if (caller.aborted || lifetime.aborted || !record(input) || !id(input.topicId, 'topic')
        || !['en', 'mr', 'mixed'].includes(input.requestedLanguage)
        || Object.keys(input).some(key => key !== 'topicId' && key !== 'requestedLanguage')) {
        throw new SessionCreationError('local');
      }
      // Only these two bounded fields are sent. The synthetic route authorizes no lesson IDs.
      const request = { topicId: input.topicId, requestedLanguage: input.requestedLanguage };
      const deadline = new AbortController();
      const signal = AbortSignal.any([caller, lifetime, deadline.signal]);
      const timeoutMs = 5000; // One local SQLite insert and read, without inference.
      const expires = performance.now() + timeoutMs;
      const timer = setTimeout(() => deadline.abort(), timeoutMs);
      try {
        const response = await fetch('/api/education/v1/sessions', {
          method: 'POST', mode: 'same-origin', cache: 'no-store', redirect: 'error', signal,
          headers: { 'Content-Type': 'application/json', 'x-myra-student-launch': capability },
          body: JSON.stringify(request),
        });
        const body: unknown = await response.json();
        const accepted = response.status === 201 && createdSession(body, request) ? body : undefined;
        const rejected = rejectedBeforeCreation(response.status, body);
        if (signal.aborted || performance.now() >= expires) throw new SessionCreationError('unconfirmed');
        if (accepted) return accepted;
        throw new SessionCreationError(rejected ? 'rejected' : 'unconfirmed');
      } catch (error) {
        throw error instanceof SessionCreationError ? error : new SessionCreationError('unconfirmed');
      } finally {
        clearTimeout(timer);
      }
    },
    async catalog({ language }: GetCatalogRequest, signal: AbortSignal) {
      if (language !== undefined && !['en', 'mr', 'mixed'].includes(language)) throw new ReadError('invalid');
      const path = 'catalog' + (language ? '?' + new URLSearchParams({ language }) : '');
      return read(path, catalog, signal, data => {
        const subjects = new Set(data.subjects.map(s => s.subjectId));
        if (subjects.size !== data.subjects.length) throw new ReadError('invalid');
        const entries: Membership = [];
        for (const subject of data.subjects) {
          for (const chapter of subject.chapters) entries.push([chapter.chapterId, subject.subjectId]);
        }
        return entries;
      });
    },
    async chapter({ chapterId }: GetChapterRequest, signal: AbortSignal) {
      if (!id(chapterId, 'chapter')) throw new ReadError('invalid');
      return read('chapters/' + chapterId, chapter, signal, data => {
        if (data.chapterId !== chapterId) throw new ReadError('invalid');
        const entries: Membership = [[chapterId, data.subjectId]];
        for (const topic of data.topics) entries.push([topic.topicId, chapterId]);
        return entries;
      });
    },
    async topic({ topicId }: GetTopicRequest, signal: AbortSignal) {
      if (!id(topicId, 'topic')) throw new ReadError('invalid');
      return read('topics/' + topicId, topic, signal, data => {
        if (data.topicId !== topicId) throw new ReadError('invalid');
        return [[topicId, data.chapterId]];
      });
    },
  };
}
export type EducationClient = ReturnType<typeof createEducationClient>;
