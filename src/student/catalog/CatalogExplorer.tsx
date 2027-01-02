import React, { useEffect, useRef, useState } from 'react';
import { ArrowLeft, ArrowRight } from 'lucide-react';
import type { GetCatalogResponse, GetChapterResponse, GetTopicResponse } from '../../../shared/education/contracts.v1';
import { ReadError, type EducationClient } from '../api/educationClient';
import type { ConnectionState } from '../api/studentConnection';
import { catalogParent, chooseChapter, chooseSubject, chooseTopic, type CatalogPage } from '../navigation';
import { startRead, type ReadState } from './catalogState';

import { matchesSelection, type ClassroomContext, type SessionState } from '../classroom/sessionState';

interface ClassroomActions {
  state: SessionState;
  start: (context: ClassroomContext) => void;
  open: () => void;
}

type Navigate = (page: CatalogPage) => void;
type RemotePage = Exclude<CatalogPage, { level: 'subject' }>;
type Result = { level: 'catalog'; data: GetCatalogResponse } | { level: 'chapter'; data: GetChapterResponse }
  | { level: 'topic'; data: GetTopicResponse };

async function loadPage(client: EducationClient, page: RemotePage, signal: AbortSignal): Promise<Result> {
  if (page.level === 'catalog') return { level: 'catalog', data: await client.catalog({ language: 'en' }, signal) };
  if (page.level === 'chapter') {
    const data = await client.chapter({ chapterId: page.chapter.chapterId }, signal);
    if (data.subjectId !== page.subject.subjectId) throw new ReadError('missing');
    return { level: 'chapter', data };
  }
  const data = await client.topic({ topicId: page.topic.topicId }, signal);
  if (data.chapterId !== page.chapter.chapterId) throw new ReadError('missing');
  return { level: 'topic', data };
}

function Options({ items, empty, choose }: {
  items: { id: string; label: string }[]; empty: string; choose: (id: string) => void;
}) {
  if (!items.length) return <p>{empty}</p>;
  return <ul className="catalog-list">{items.map(item => <li key={item.id}>
    <button type="button" onClick={() => choose(item.id)}>{item.label}<ArrowRight aria-hidden="true"/></button>
  </li>)}</ul>;
}

export function SessionAction({ context, actions }: { context: ClassroomContext; actions?: ClassroomActions }) {
  const state = actions?.state;
  const [language,setLanguage] = useState<NonNullable<ClassroomContext['language']>>('en');
  if (state?.status === 'pending') return <p role="status">Creating your classroom session…</p>;
  if (state?.status === 'unconfirmed') return <p role="alert">Session creation could not be confirmed.
    A session may already exist. Another request cannot be sent in this launch.</p>;
  if (state?.status === 'established') return <><p role="status">Classroom session established.</p>
    <button className="primary" type="button" onClick={actions?.open}>Open classroom · {state.context.detail.title}</button></>;
  return <>{(state?.status === 'local' || state?.status === 'rejected') && <p role="alert">
    {state.status === 'local' ? 'The request could not be sent.' : 'The backend declined the session request.'}</p>}
    <label>Teaching language <select value={language}
      onChange={e => setLanguage(e.target.value as typeof language)}>
      <option value="en">English</option><option value="mr">मराठी</option><option value="mixed">English + मराठी</option>
    </select></label>
    <button className="primary" type="button" disabled={!actions || state?.status === 'unavailable' || !matchesSelection(context)}
      onClick={() => actions?.start({...context,language})}>Start learning</button></>;
}

function TopicDetails({ data, action }: { data: GetTopicResponse; action: React.ReactNode }) {
  const references = data.references.filter(item => item.verificationStatus === 'verified');
  return <div className="topic-details">
    <h2>Learning objectives</h2>
    {data.objectives.length ? <ul>{data.objectives.map(o => <li key={o.objectiveId}>{o.description}</li>)}</ul>
      : <p>No learning objectives are listed.</p>}
    {!!data.concepts.length && <><h2>Concepts</h2><ul>{data.concepts.map(c => <li key={c.conceptId}>{c.label}</li>)}</ul></>}
    <h2>Lessons</h2><p>{data.lessonIds.length ? `Listed lessons: ${data.lessonIds.length}` : 'No lessons are listed for this topic.'}</p>
    {!!references.length && <><h2>Reviewed references</h2><ul>{references.map(r =>
      <li key={r.referenceId}>{r.source.title} ({r.source.edition}) · {r.location.section ?? r.location.page}</li>)}</ul></>}
    {action}
  </div>;
}

export function CatalogResult({ page, state, navigate, retry, actions }: {
  page: RemotePage; state: ReadState<Result>; navigate: Navigate; retry: () => void; actions?: ClassroomActions;
}) {
  if (state.status === 'loading') return <p role="status">Loading {page.level}…</p>;
  if (state.status === 'error') return <div className="catalog-error"><p role="alert">{state.error.message}</p>
    <button type="button" className="secondary" onClick={retry}>Try again</button></div>;
  const result = state.data;
  if (result.level === 'catalog') return <Options items={result.data.subjects.map(s => ({ id: s.subjectId, label: s.label }))}
    empty="No subjects are listed in this catalog." choose={id => { const next = chooseSubject(result.data, id); if (next) navigate(next); }}/>;
  if (result.level === 'chapter' && page.level === 'chapter') return <><h2>Topics in {result.data.title}</h2>
    <Options items={result.data.topics.map(t => ({ id: t.topicId, label: t.title }))} empty="No topics are listed for this chapter."
      choose={id => { const next = chooseTopic(page, result.data, id); if (next) navigate(next); }}/></>;
  if (result.level === 'topic' && page.level === 'topic') return <TopicDetails data={result.data}
    action={<SessionAction context={{ page, detail: result.data }} actions={actions}/>}/>;
  return null;
}

function LiveRead({ page, client, navigate, actions, onAccessLost }: { onAccessLost?: () => void; page: RemotePage; client: EducationClient; navigate: Navigate; actions?: ClassroomActions }) {
  const [state, setState] = useState<ReadState<Result>>({ status: 'loading' });
  const [attempt, setAttempt] = useState(0);
  useEffect(() => startRead(signal => loadPage(client, page, signal), result => {
    if (result.status === 'error' && result.error.kind === 'access') onAccessLost?.();
    setState(result);
  }), [client, page, attempt, onAccessLost]);
  return <CatalogResult actions={actions} page={page} state={state} navigate={navigate} retry={() => {
    setState({ status: 'loading' }); setAttempt(current => current + 1);
  }}/>;
}

export function CatalogExplorer({ page, navigate, home, connection, client, actions, onAccessLost }: {
  onAccessLost?: () => void;
  page: CatalogPage; navigate: Navigate; home: () => void; connection: ConnectionState; client?: EducationClient; actions?: ClassroomActions;
}) {
  const heading = useRef<HTMLHeadingElement>(null);
  useEffect(() => { heading.current?.focus(); }, [page]);
  const parent = catalogParent(page);
  const title = page.level === 'catalog' ? 'Subjects' : page.level === 'subject' ? page.subject.label
    : page.level === 'chapter' ? page.chapter.label : page.topic.title;
  const back = page.level === 'catalog' ? 'Home' : parent.level === 'catalog' ? 'Subjects'
    : parent.level === 'subject' ? parent.subject.label : parent.chapter.label;
  const key = page.level === 'topic' ? page.topic.topicId : page.level === 'chapter' ? page.chapter.chapterId : page.level;
  return <section className="subjects-page">
    <button className="secondary" type="button" onClick={() => page.level === 'catalog' ? home() : navigate(parent)}>
      <ArrowLeft aria-hidden="true"/>Back to {back}</button>
    <p className="eyebrow">Synthetic curriculum</p><h1 tabIndex={-1} ref={heading}>{title}</h1>
    {connection !== 'connected' || !client ? <p role="status">{connection === 'unavailable'
      ? 'Student connection unavailable. Reopen the student application.' : 'Waiting for the student connection…'}</p>
      : page.level === 'subject' ? <><h2>Chapters</h2><Options items={page.subject.chapters.map(c => ({ id: c.chapterId, label: c.label }))}
        empty="No chapters are listed for this subject." choose={id => { const next = chooseChapter(page.subject, id); if (next) navigate(next); }}/></>
      : <div key={key}><LiveRead onAccessLost={onAccessLost} actions={actions} page={page} client={client} navigate={navigate}/></div>}
  </section>;
}
