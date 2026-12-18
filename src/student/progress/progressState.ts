import type { ObjectiveId, ObjectiveProgressState, SubjectId, SubjectSummary } from '../../../shared/education/contracts.v1';
import { type EducationClient, ProgressError, ReadError } from '../api/educationClient';
import type { createTeachingOwner } from '../classroom/teachingState';

type Reads = Pick<EducationClient, 'catalog' | 'chapter' | 'topic' | 'progress'>;
type Goal = { objectiveId: ObjectiveId; description: string; state?: ObjectiveProgressState };
type Topic = { id: string; title: string; goals: Goal[] };
type Chapter = { id: string; title: string; topics: Topic[] };
type View = { subject: SubjectSummary; chapters: Chapter[]; hasRecords: boolean; hasGoals: boolean };
type Scope = { subjects: SubjectSummary[]; selected?: SubjectId };
type Failure = Exclude<ProgressError['kind'], 'cancelled'> | 'curriculum' | 'stale' | 'inconsistent';
export type ProgressState = Scope & (
  | { status: 'idle' | 'loading' | 'disposed' | 'noSubjects' }
  | { status: 'ready' | 'refreshing'; view: View }
  | { status: 'unavailable'; reason: Failure; view?: View }
);

function requireMatch(valid: boolean) {
  if (!valid) throw new ReadError('invalid');
}

// Stage membership locally. A cancelled or incomplete hierarchy cannot claim an objective.
async function hierarchy(client: Reads, subject: SubjectSummary, signal: AbortSignal, known: Map<string, string>) {
  const chapters: Chapter[] = [];
  const owners = new Map<ObjectiveId, string>();
  const topics = new Set<string>();
  const namespace = subject.subjectId.split(':')[0] + ':';
  requireMatch(subject.chapters.length <= 32);
  for (const summary of subject.chapters) {
    signal.throwIfAborted();
    const chapter = await client.chapter({ chapterId: summary.chapterId }, signal);
    signal.throwIfAborted();
    requireMatch(chapter.subjectId === subject.subjectId && chapter.chapterId === summary.chapterId
      && chapter.chapterId.startsWith(namespace) && chapter.topics.length + topics.size <= 128);
    const group: Chapter = { id: chapter.chapterId, title: chapter.title, topics: [] };
    for (const topic of chapter.topics) {
      requireMatch(!topics.has(topic.topicId) && topic.topicId.startsWith(namespace) && topic.objectiveIds.length <= 20);
      topics.add(topic.topicId);
      const expected = new Set(topic.objectiveIds);
      requireMatch(expected.size === topic.objectiveIds.length);
      signal.throwIfAborted();
      const detail = await client.topic({ topicId: topic.topicId }, signal);
      signal.throwIfAborted();
      requireMatch(detail.topicId === topic.topicId && detail.chapterId === chapter.chapterId
        && detail.objectives.length === expected.size);
      const goals = detail.objectives.map(({ objectiveId, topicId, description }) => {
        requireMatch(topicId === topic.topicId && objectiveId.startsWith(namespace) && expected.delete(objectiveId)
          && !owners.has(objectiveId) && owners.size < 256
          && (!known.has(objectiveId) || known.get(objectiveId) === topicId));
        owners.set(objectiveId, topicId);
        return { objectiveId, description };
      });
      group.topics.push({ id: topic.topicId, title: detail.title, goals });
    }
    chapters.push(group);
  }
  return { chapters, owners };
}

export function createProgressOwner(client: Reads) {
  const listeners = new Set<() => void>();
  let state: ProgressState = { status: 'idle', subjects: [] };
  let request: AbortController | undefined;
  // One floor per authenticated connection, across subjects and classroom visits.
  let revision = 0;
  let detach: (() => void) | undefined;
  const signatures = new Map<SubjectId, string>();
  const known = new Map<string, string>();
  function publish(next: ProgressState) {
    state = next;
    for (const listener of listeners) listener();
  }
  function advance(next: number) {
    if (!Number.isSafeInteger(next) || next <= revision) return false;
    revision = next;
    signatures.clear();
    return true;
  }
  function observeProgress(teaching: ReturnType<typeof createTeachingOwner>) {
    detach?.();
    if (state.status === 'disposed') return () => {};
    const unsubscribe = teaching.subscribe(() => {
      const snapshot = teaching.snapshot();
      if (!(snapshot.status === 'assessment' && snapshot.phase === 'graded') &&
          !(snapshot.status === 'activity' && snapshot.phase === 'terminal')) return;
      // Commit before notifying subscribers, which may synchronously navigate or refresh.
      if (advance(snapshot.result.progressRevision) && state.status === 'ready') {
        publish({ ...state, status: 'unavailable', reason: 'stale' });
      }
    });
    detach = unsubscribe;
    return () => {
      unsubscribe();
      if (detach === unsubscribe) detach = undefined;
    };
  }
  function clear() {
    signatures.clear();
    known.clear();
  }
  function stop(status: 'idle' | 'disposed') {
    if (state.status === 'disposed') return;
    const previous = request;
    request = undefined;
    if (status === 'disposed') {
      detach?.();
      detach = undefined;
      revision = 0;
      clear();
    }
    publish({ status, subjects: [], selected: status === 'idle' ? state.selected : undefined });
    previous?.abort();
    if (status === 'disposed') listeners.clear();
  }
  async function load(selected = state.selected) {
    if (state.status === 'disposed' || (request && selected === state.selected)) return;
    const previous = request;
    const attempt = new AbortController();
    request = attempt;
    const { signal } = attempt;
    const current = () => request === attempt && !signal.aborted;
    const retained = selected === state.selected && 'view' in state ? state.view : undefined;
    let scope: Scope = { selected, subjects: state.subjects };
    previous?.abort();
    if (!current()) return;
    publish(retained ? { ...scope, status: 'refreshing', view: retained } : { ...scope, status: 'loading' });
    try {
      if (!current()) return;
      const { subjects } = await client.catalog({}, signal);
      if (!current()) return;
      requireMatch(subjects.length <= 8);
      const subject = selected ? subjects.find(s => s.subjectId === selected) : subjects[0];
      scope = { subjects, selected: subject?.subjectId };
      if (!subject) {
        if (selected) throw new ProgressError('missing');
        return publish({ ...scope, status: 'noSubjects' });
      }
      if (!retained) publish({ ...scope, status: 'loading' });
      if (!current()) return;
      const { chapters, owners } = await hierarchy(client, subject, signal, known);
      if (!current()) return;
      const result = await client.progress({ subjectId: subject.subjectId }, signal, current);
      if (!current()) return;
      const rows = new Map(result.objectives.map(row => [row.objectiveId, row.state]));
      requireMatch(rows.size === result.objectives.length && [...rows.keys()].every(id => owners.has(id)));
      const signature = JSON.stringify([...rows].sort(([a], [b]) => a < b ? -1 : a > b ? 1 : 0));
      for (const chapter of chapters) for (const topic of chapter.topics) {
        for (const goal of topic.goals) goal.state = rows.get(goal.objectiveId);
      }
      if (!current()) return;
      const prior = signatures.get(subject.subjectId);
      if (result.revision < revision || (result.revision === revision && prior !== undefined && prior !== signature)) {
        return publish({ ...scope, status: 'unavailable', reason: result.revision < revision ? 'stale' : 'inconsistent',
          view: retained });
      }
      advance(result.revision);
      signatures.set(subject.subjectId, signature);
      for (const [id, parent] of owners) known.set(id, parent);
      publish({ ...scope, status: 'ready', view: { subject, chapters, hasRecords: !!rows.size, hasGoals: !!owners.size } });
    } catch (error) {
      if (!current()) return;
      if (error instanceof ProgressError && error.kind === 'cancelled') return stop('disposed');
      if (error instanceof ReadError && error.kind === 'cancelled') return stop('disposed');
      const reason = error instanceof ProgressError ? error.kind
        : error instanceof ReadError && error.kind === 'access' ? 'launch' : 'curriculum';
      if (reason === 'cancelled') return;
      if (reason === 'launch' || reason === 'learner') {
        clear();
        return publish({ status: 'unavailable', subjects: [], reason });
      }
      publish({ ...scope, status: 'unavailable', reason });
    } finally {
      if (current()) request = undefined;
    }
  }
  return {
    observeProgress,
    snapshot: () => state,
    subscribe(listener: () => void) {
      listeners.add(listener);
      return () => { listeners.delete(listener); };
    },
    open: () => state.status === 'idle' ? load() : undefined,
    refresh: () => !request && state.status !== 'idle' ? load() : undefined,
    select: (id: string) => {
      const subject = state.subjects.find(s => s.subjectId === id);
      if (subject && subject.subjectId !== state.selected) return load(subject.subjectId);
    },
    leave: () => stop('idle'),
    dispose: () => stop('disposed'),
  };
}

export type ProgressOwner = Omit<ReturnType<typeof createProgressOwner>, 'observeProgress'>;
