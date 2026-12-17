import React, { useEffect, useRef, useState, useSyncExternalStore } from 'react';
import { ArrowRight, Atom, BookOpen, BookOpenCheck, ChartNoAxesColumn, ClipboardList,
  GraduationCap, House, Info, Landmark, Puzzle, Settings } from 'lucide-react';
import { destinations, initialDestination, isAvailable, selectDestination } from './navigation';
import type { AvailableDestination, CatalogPage, Destination } from './navigation';
import { StudentConnectionStatus } from './StudentConnectionStatus';
import { observeStudentConnection, type ConnectionState } from './api/studentConnection';
import type { EducationClient } from './api/educationClient';
import { CatalogExplorer } from './catalog/CatalogExplorer';

import { createTeachingOwner } from './classroom/teachingState';
import { Practice } from './practice/Practice';
import { TeacherCharacter } from './character/TeacherCharacter';
import { Classroom } from './classroom/Classroom';
import { createSessionOwner } from './classroom/sessionState';

const icons = { Home: House, Subjects: BookOpen, Classroom: GraduationCap, Practice: ClipboardList,
  Activities: Puzzle, 'My Progress': ChartNoAxesColumn, Settings } satisfies Record<Destination, typeof House>;

function SubjectCards() {
  return <div className="subject-grid">
    <article className="subject-card science"><div className="subject-symbol"><Atom aria-hidden="true"/></div>
      <div><h3>Science</h3><p>Observe, question and explore the natural world.</p></div></article>
    <article className="subject-card history"><div className="subject-symbol"><Landmark aria-hidden="true"/></div>
      <div><h3>History</h3><p>Discover how we learn about people and the past.</p></div></article>
  </div>;
}

export function StudentApp() {
  const [page, setPage] = useState<AvailableDestination>(initialDestination);
  const [connection, setConnection] = useState<{ state: ConnectionState; client?: EducationClient }>({ state: 'connecting' });
  const [owner, setOwner] = useState(() => createSessionOwner());
  const session = useSyncExternalStore(owner.subscribe, owner.snapshot, owner.snapshot);
  useEffect(() => {
    let activeOwner: ReturnType<typeof createSessionOwner> | undefined;
    const disconnect = observeStudentConnection((state, client) => {
      setConnection({ state, client });
      if (client) {
        activeOwner = createSessionOwner(client);
        setOwner(activeOwner);
      }
    });
    return () => { disconnect(); activeOwner?.dispose(); };
  }, []);
  const established = connection.state === 'connected' && session.status === 'established';
  const [teaching, setTeaching] = useState<ReturnType<typeof createTeachingOwner>>();
  useEffect(() => {
    if (session.status !== 'established' || !connection.client) return;
    const active = createTeachingOwner(session, connection.client);
    setTeaching(active);
    return () => active.dispose();
  }, [session, connection.client]);
  const [catalogPage, setCatalogPage] = useState<CatalogPage>({ level: 'catalog' });
  const heading = useRef<HTMLHeadingElement>(null);
  const previous = useRef(page);
  useEffect(() => {
    if (previous.current !== page) heading.current?.focus();
    previous.current = page;
  }, [page]);
  const go = (target: Destination) => {
    if (target === 'Subjects') setCatalogPage({ level: 'catalog' });
    setPage(current => selectDestination(current, target, established));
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
        return <li key={destination}><button type="button" disabled={!isAvailable(destination, established)}
          aria-current={page === destination ? 'page' : undefined} onClick={() => go(destination)}>
          <Icon aria-hidden="true"/><span>{destination}</span>
          {!isAvailable(destination, established) && <small>Later</small>}
        </button></li>;
      })}</ul></nav>
      <div className="student-content">
        {page === 'Home' ? <>
          <div className="hero"><section><p className="eyebrow"><BookOpen aria-hidden="true"/> Student home</p>
            <h1 ref={heading} tabIndex={-1}>Welcome to your learning space</h1>
            <p>Meet MISS. MYRA and explore the subjects in your classroom preview.</p>
            <button type="button" className="primary" onClick={() => go('Subjects')}>Explore subjects <ArrowRight aria-hidden="true"/></button>
          </section><TeacherCharacter presentation="neutral"/></div>
          <section className="subject-section"><h2>Subject previews</h2><p>Explore the learning areas planned for your classroom.</p><SubjectCards/></section>
          <section><h2>Coming later</h2><div className="future-grid">
            <div><Puzzle aria-hidden="true"/><span><strong>Learning activities</strong><small>Interactive activities are planned.</small></span></div>
            <div><ChartNoAxesColumn aria-hidden="true"/><span><strong>My Progress</strong><small>Your learning record will appear here.</small></span></div>
          </div></section>
        </> : page === 'Practice' && established ? (
          teaching?.classroom === session ? <Practice owner={teaching} back={() => go('Classroom')}/> :
            <p role="status">Connecting to the classroom…</p>
        ) : page === 'Classroom' && established ? <Classroom practice={() => go('Practice')} teaching={teaching?.classroom === session ? teaching : undefined} state={session} back={() => {
          setCatalogPage(session.context.page);
          setPage('Subjects');
        }}/> : <CatalogExplorer actions={{ state: session, start: owner.start, open: () => go('Classroom') }} page={catalogPage} navigate={setCatalogPage} home={() => go('Home')}
          connection={connection.state} client={connection.client}/>}
        <aside className="development"><Info aria-hidden="true"/><div><strong>Internal synthetic development</strong>
          <p>This preview uses example material. Student lessons and records are unavailable.</p></div></aside>
        <footer>Marathi text preview <span lang="mr">शिकूया एकत्र</span></footer>
      </div>
    </div>
  </div>;
}
