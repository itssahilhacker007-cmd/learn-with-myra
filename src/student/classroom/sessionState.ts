import type { GetTopicResponse, StartSessionResponse } from '../../../shared/education/contracts.v1';
import { SessionCreationError, type EducationClient } from '../api/educationClient';
import type { CatalogPage } from '../navigation';

export interface ClassroomContext {
  page: Extract<CatalogPage, { level: 'topic' }>;
  detail: GetTopicResponse;
  language?: StartSessionResponse['requestedLanguage'];
}

export function matchesSelection({ page, detail }: ClassroomContext) {
  return page.subject.chapters.some(chapter => chapter.chapterId === page.chapter.chapterId)
    && detail.chapterId === page.chapter.chapterId && detail.topicId === page.topic.topicId;
}

export type SessionState =
  | { status: 'idle' | 'unavailable' }
  | { status: 'pending' | 'unconfirmed' | 'local' | 'rejected'; context: ClassroomContext }
  | { status: 'established'; context: ClassroomContext; session: StartSessionResponse };

export function createSessionOwner(client?: Pick<EducationClient, 'createSession'>) {
  let state: SessionState = { status: client ? 'idle' : 'unavailable' };
  const listeners = new Set<() => void>();
  const lifetime = new AbortController();
  function publish(next: SessionState) {
    state = next;
    for (const listener of listeners) listener();
  }
  return {
    snapshot: () => state,
    subscribe(listener: () => void) {
      listeners.add(listener);
      return () => { listeners.delete(listener); };
    },
    dispose() {
      lifetime.abort();
      publish({ status: 'unavailable' });
    },
    release(session: StartSessionResponse) {
      if (state.status === 'established' && state.session === session) publish({status:'idle'});
    },
    async start(context: ClassroomContext) {
      if (!client || !['idle', 'local', 'rejected'].includes(state.status) || !matchesSelection(context)) return;
      publish({ status: 'pending', context });
      try {
        const session = await client.createSession({
          topicId: context.detail.topicId, requestedLanguage: context.language ?? 'en',
        }, lifetime.signal);
        if (!lifetime.signal.aborted) publish({ status: 'established', context, session });
      } catch (error) {
        if (!lifetime.signal.aborted) publish({
          status: error instanceof SessionCreationError ? error.kind : 'unconfirmed', context,
        });
      }
    },
  };
}
