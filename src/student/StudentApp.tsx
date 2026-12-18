import React, { useEffect, useRef, useState, useSyncExternalStore } from 'react';
import { ArrowRight, Atom, BookOpen, BookOpenCheck, ChartNoAxesColumn, ClipboardList,
  GraduationCap, House, Info, Landmark, Puzzle, Settings } from 'lucide-react';
import { destinations, initialDestination, isAvailable, selectDestination } from './navigation';
import type { AvailableDestination, CatalogPage, Destination } from './navigation';
import { StudentConnectionStatus } from './StudentConnectionStatus';
import { observeStudentConnection, type ConnectionState } from './api/studentConnection';
import type { EducationClient } from './api/educationClient';
import { CatalogExplorer } from './catalog/CatalogExplorer';

import { createPlayback, type Playback } from './voice/playbackState';
import { createWebAudio } from './voice/webAudio';
import { createTeachingOwner } from './classroom/teachingState';
import { Progress } from './progress/Progress';
import { createProgressOwner } from './progress/progressState';
import { Activity } from './activities/Activity';
import { Practice } from './practice/Practice';
import { Classroom } from './classroom/Classroom';
import { createSessionOwner } from './classroom/sessionState';

const icons = { Home: House, Subjects: BookOpen, Classroom: GraduationCap, Practice: ClipboardList,
  Activities: Puzzle, 'My Progress': ChartNoAxesColumn, Settings } satisfies Record<Destination, typeof House>;

function TeacherFigure() {
  return <figure className="teacher">
    <svg viewBox="0 0 220 150" role="img" aria-label="Temporary illustration of MISS. MYRA holding an open book">
      <circle cx="110" cy="78" r="67" fill="#f3cf81"/>
      <g fill="none" stroke="#d1e3cf" strokeWidth="2">
        <path d="M22 45q10 0 10-10 0 10 10 10-10 0-10 10 0-10-10-10ZM177 88l9-14 9 14Z"/>
        <circle cx="182" cy="36" r="5"/><path d="M17 106l13-4m-10 13 10-5"/>
      </g>
      <path d="M65 91q-6-64 44-69 48-3 48 72l-14 24H78Z" fill="#233940"/>
      <path d="M55 144q5-40 43-46h24q37 5 43 46" fill="#c27455"/>
      <path d="M98 89v14q11 13 24 0V88" fill="#b67451"/>
      <path d="M80 58q17-3 33-23 8 17 28 22v15q-2 27-30 28-28-2-31-29Z" fill="#e8ad80"/>
      <g fill="none" stroke="#29393a" strokeWidth="3">
        <rect x="82" y="61" width="22" height="14" rx="6"/><rect x="116" y="61" width="22" height="14" rx="6"/>
        <path d="M104 65q6-4 12 0m-13 18q7 6 14 0"/>
      </g>
      <path d="M67 109q20-6 43 5 22-11 43-5l-5 30q-17-3-38 5-21-8-38-5Z" fill="#fff4d9" stroke="#275650" strokeWidth="3"/>
      <path d="M110 115v25" stroke="#b0a582" strokeWidth="2"/>
    </svg>
    <figcaption><strong>MISS. MYRA</strong><span>Synthetic teacher placeholder</span></figcaption>
  </figure>;
}

function SubjectCards() {
  return <div className="subject-grid">
    <article className="subject-card science"><div className="subject-symbol"><Atom aria-hidden="true"/></div>
      <div><h3>Science</h3><p>Observe, question and explore the natural world.</p></div></article>
    <article className="subject-card history"><div className="subject-symbol"><Landmark aria-hidden="true"/></div>
      <div><h3>History</h3><p>Discover how we learn about people and the past.</p></div></article>
  </div>;
}

type ProgressConnection = ReturnType<typeof createProgressOwner>;

type Visited = Record<'Classroom' | 'Practice' | 'Activities', boolean>;

export function RetainedScreen({ screen, sessionId, visited, page, children }: {
  screen: keyof Visited; sessionId: string; visited: Visited; page: AvailableDestination; children: React.ReactNode;
}) {
  if (!visited[screen]) return null;
  return <React.Activity key={sessionId} mode={page === screen ? 'visible' : 'hidden'}>{children}</React.Activity>;
}

export function navigateStudent(target: Destination, established: boolean, activities: boolean,
  progress: Pick<ProgressConnection, 'open'> | undefined, playback: Pick<Playback, 'setVisible'> | undefined) {
  if (!isAvailable(target, established, { connected: !!progress, activities })) return false;
  if (target !== 'Classroom') playback?.setVisible(false);
  if (target === 'My Progress') void progress?.open();
  return true;
}

// One latch per authenticated connection, including time between classroom owners.
export function createCatalogPlaybackGuard() {
  let disposed = false;
  let denied = false;
  let attached: Pick<Playback, 'accessLost'> | undefined;
  return {
    onAccessLost() {
      if (disposed || denied) return;
      denied = true;
      attached?.accessLost();
    },
    attach(speech: Pick<Playback, 'accessLost'>) {
      if (disposed) return () => {};
      attached = speech;
      if (denied) speech.accessLost();
      return () => { if (attached === speech) attached = undefined; };
    },
    dispose() { disposed = true; attached = undefined; },
  };
}

export function StudentApp() {
  const [audio] = useState(() => createWebAudio());
  const playback = useRef<Playback | undefined>(undefined);
  const [page, setPage] = useState<AvailableDestination>(initialDestination);
  const [connection, setConnection] = useState<{ state: ConnectionState; client?: EducationClient; progress?: ProgressConnection;
    catalogGuard?: ReturnType<typeof createCatalogPlaybackGuard> }>({ state: 'connecting' });
  const [owner, setOwner] = useState(() => createSessionOwner());
  const session = useSyncExternalStore(owner.subscribe, owner.snapshot, owner.snapshot);
  useEffect(() => {
    let activeOwner: ReturnType<typeof createSessionOwner> | undefined;
    let progress: ProgressConnection | undefined;
    let catalogGuard: ReturnType<typeof createCatalogPlaybackGuard> | undefined;
    const disconnect = observeStudentConnection((state, client) => {
      catalogGuard?.dispose();
      playback.current?.dispose();
      progress?.dispose();
      activeOwner?.dispose();
      progress = client ? createProgressOwner(client) : undefined;
      catalogGuard = client ? createCatalogPlaybackGuard() : undefined;
      setConnection({ state, client, progress, catalogGuard });
      if (client) {
        activeOwner = createSessionOwner(client);
        setOwner(activeOwner);
      }
    });
    return () => { catalogGuard?.dispose(); playback.current?.dispose(); progress?.dispose(); disconnect(); activeOwner?.dispose(); };
  }, []);
  const established = connection.state === 'connected' && session.status === 'established';
  const [teaching, setTeaching] = useState<ReturnType<typeof createTeachingOwner>>();
  useEffect(() => {
    if (session.status !== 'established' || !connection.client || !connection.progress) return;
    const active = createTeachingOwner(session, connection.client);
    // Subscribe before exposing the owner to any reentrant UI listeners.
    // observeStudentConnection only accepts a successful synthetic fixture handshake.
    const speech = createPlayback(connection.client, owner, active, audio, true);
    const detachCatalog = connection.catalogGuard?.attach(speech);
    playback.current = speech;
    const progress = connection.progress;
    const detach = progress.observeProgress(active);
    const unwatch = progress.subscribe(() => {
      const snapshot = progress.snapshot();
      if (snapshot.status === 'unavailable' && (snapshot.reason === 'launch' || snapshot.reason === 'learner')) {
        speech.accessLost();
      }
    });
    setTeaching(active);
    return () => {
      detachCatalog?.();
      playback.current = undefined;
      speech.dispose();
      unwatch();
      detach();
      active.dispose();
    };
  }, [session, owner, connection.client, connection.progress, connection.catalogGuard, audio]);
  React.useLayoutEffect(() => {
    const speech = playback.current;
    if (!speech || teaching?.classroom !== session) return;
    const update = () => speech.setVisible(page === 'Classroom' && !document.hidden);
    const hide = () => speech.setVisible(false);
    update();
    document.addEventListener('visibilitychange', update);
    window.addEventListener('pagehide', hide);
    window.addEventListener('pageshow', update);
    return () => {
      hide();
      document.removeEventListener('visibilitychange', update);
      window.removeEventListener('pagehide', hide);
      window.removeEventListener('pageshow', update);
    };
  }, [page, session, teaching]);
  const [catalogPage, setCatalogPage] = useState<CatalogPage>({ level: 'catalog' });
  const heading = useRef<HTMLHeadingElement>(null);
  // Keep local form drafts mounted across dashboard visits. The classroom owner stays independent.
  const [visited, setVisited] = useState({ Practice: false, Classroom: false, Activities: false });
  const previous = useRef(page);
  useEffect(() => {
    if (previous.current !== page) heading.current?.focus();
    previous.current = page;
  }, [page]);
  const progress = connection.progress;
  const activities = teaching?.classroom === session && !!teaching.activity;
  const eligibility = { connected: !!progress, activities };
  const go = (target: Destination, catalog?: CatalogPage) => {
    if (!navigateStudent(target, established, activities, progress, playback.current)) return;
    if (target === 'Classroom' || target === 'Practice' || target === 'Activities') setVisited(old => ({ ...old, [target]: true }));
    if (target !== 'My Progress' && page === 'My Progress') progress?.leave();
    if (target === 'Subjects') setCatalogPage(catalog ?? { level: 'catalog' });
    setPage(current => selectDestination(current, target, established, eligibility));
  };
  return <div className="student-shell" lang="en">
    <header className="student-header">
      <div className="brand"><span className="brand-mark"><BookOpenCheck aria-hidden="true"/></span>
        <div><strong>Learn with MYRA</strong><small>Student learning space</small></div></div>
      <div className="header-meta"><span>English interface</span><StudentConnectionStatus state={connection.state}/></div>
    </header>
    <div className="student-layout">
      <nav aria-label="Student navigation"><h2>Your workspace</h2><ul>{destinations.map(destination => {
        const Icon = icons[destination];
        return <li key={destination}><button type="button" disabled={!isAvailable(destination, established, eligibility)}
          aria-current={page === destination ? 'page' : undefined} onClick={() => go(destination)}>
          <Icon aria-hidden="true"/><span>{destination}</span>
          {!isAvailable(destination, established, eligibility) && <small>Later</small>}
        </button></li>;
      })}</ul></nav>
      <div className="student-content">
        {page === 'Home' ? <>
          <div className="hero"><section><p className="eyebrow"><BookOpen aria-hidden="true"/> Student home</p>
            <h1 ref={heading} tabIndex={-1}>Welcome to your learning space</h1>
            <p>Meet MISS. MYRA and explore the subjects in your classroom preview.</p>
            <button type="button" className="primary" onClick={() => go('Subjects')}>Explore subjects <ArrowRight aria-hidden="true"/></button>
          </section><TeacherFigure/></div>
          <section className="subject-section"><h2>Subject previews</h2><p>Explore the learning areas planned for your classroom.</p><SubjectCards/></section>
          <section><h2>Coming later</h2><div className="future-grid">
            <div><Puzzle aria-hidden="true"/><span><strong>More activities</strong><small>Additional learning games are planned.</small></span></div>
          </div></section>
        </> : page === 'My Progress' ? (
          progress ? <Progress owner={progress} home={() => go('Home')} heading={heading}/> :
            <p role="status">Student access is unavailable.</p>
        ) : page === 'Activities' || page === 'Practice' || page === 'Classroom' ? null : <CatalogExplorer actions={{ state: session, start: owner.start, open: () => go('Classroom') }} page={catalogPage} navigate={setCatalogPage} home={() => go('Home')}
          connection={connection.state} client={connection.client} onAccessLost={connection.catalogGuard?.onAccessLost}/>}
        {established && activities && <RetainedScreen screen="Activities" sessionId={session.session.sessionId} visited={visited} page={page}>
          <Activity owner={teaching} back={() => go('Classroom')}/>
        </RetainedScreen>}
        {established && <RetainedScreen screen="Practice" sessionId={session.session.sessionId} visited={visited} page={page}>
          {teaching?.classroom === session ? <Practice owner={teaching} back={() => go('Classroom')}/> :
            <p role="status">Connecting to the classroom…</p>}
        </RetainedScreen>}
        {established && <RetainedScreen screen="Classroom" sessionId={session.session.sessionId} visited={visited} page={page}>
          <Classroom activities={() => go('Activities')} practice={() => go('Practice')} teaching={teaching?.classroom === session ? teaching : undefined}
            playback={teaching?.classroom === session ? playback.current : undefined}
            state={session} teacher={<TeacherFigure/>} back={() => go('Subjects', session.context.page)}/>
        </RetainedScreen>}
        <aside className="development"><Info aria-hidden="true"/><div><strong>Internal synthetic development</strong>
          <p>This preview uses example material. Only synthetic learning records are used.</p></div></aside>
        <footer>Marathi text preview <span lang="mr">शिकूया एकत्र</span></footer>
      </div>
    </div>
  </div>;
}
