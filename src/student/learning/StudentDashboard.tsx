import React, { useLayoutEffect, useRef, useState, useSyncExternalStore } from 'react';
import { BookOpen, ClipboardList, Orbit, Presentation } from 'lucide-react';
import { ClassroomPresentation } from '../classroom/presentation/ClassroomPresentation';
import { pair, words, type Language } from '../classroom/presentation/presentationContent';
import { CosmicAdventureWorld } from '../missions/world/CosmicAdventureWorld';
import { createCosmicWorld, syntheticDemo, type CosmicWorld } from '../missions/world/cosmicWorldState';
import { RevisionCentre, StudyNotice } from './Study';
import { ExamPreparation } from './ExamPreparation';
import { ProgressSummary } from './ProgressPresentation';
import { first, material, subjects, type Availability } from './topics';

const pages = {
  home: pair('What would you like to explore?', 'आज काय पाहूया?'),
  revision: pair('Revision Centre','उजळणी केंद्र'),
  practice: pair('Exam preparation','परीक्षेची तयारी'),
  classroom: words.classroom,
  cosmic: pair('Cosmic Adventure','अंतराळ सफर'),
};
type Page = keyof typeof pages;
const shortcuts = [
  ['revision',BookOpen], ['practice',ClipboardList], ['classroom',Presentation], ['cosmic',Orbit],
] as const;
const home = pair('Back to dashboard','मुख्य पानावर परत जा');

function Adventure({ lang, exit }: { lang: Language; exit: (code: Language) => void }) {
  const [world, setWorld] = useState<CosmicWorld>();
  useLayoutEffect(() => {
    const instance = createCosmicWorld(syntheticDemo,lang);
    setWorld(instance);
    return () => instance.dispose();
  }, [lang]);
  return world ? <WorldPreview world={world} exit={exit}/> : null;
}

function WorldPreview({ world, exit }: { world: CosmicWorld; exit: (code: Language) => void }) {
  const { lang } = useSyncExternalStore(world.subscribe, world.snapshot, world.snapshot);
  return <>
    <button type="button" className="study-return" lang={lang} onClick={() => exit(world.snapshot().lang)}>{home[lang]}</button>
    <CosmicAdventureWorld world={world}/>
  </>;
}

// A self-contained sample, without production routing or student data.
export function StudentDashboard({ initialLanguage, availability = 'ready' }: {
  initialLanguage?: Language; availability?: Availability;
}) {
  const [lang, setLang] = useState<Language>(initialLanguage === 'mr' ? 'mr' : 'en');
  const [page, open] = useState<Page>('home');
  const [selection, change] = useState(first);
  const [recent, remember] = useState<'revision' | 'practice' | 'classroom'>();
  const heading = useRef<HTMLHeadingElement>(null);
  const ready = availability === 'ready';
  const lesson = material(selection);
  useLayoutEffect(() => { heading.current?.focus(); }, [page]);
  function visit(target: Exclude<Page,'home'>) {
    if (target !== 'cosmic') {
      if (!ready) return;
      remember(target);
    }
    open(target);
  }
  const study = { lang, selection, change, availability };
  if (page === 'classroom') return <ClassroomPresentation lesson={lesson} initialLanguage={lang}
    condition={ready ? 'ready' : availability === 'loading' ? 'loading' : availability === 'empty' ? 'empty' : 'recoverable'}
    back={() => open('home')}/>;
  if (page === 'cosmic') return <Adventure lang={lang} exit={code => { setLang(code); open('home'); }}/>;
  return <main className="myra-class-preview myra-learning" lang={lang}>
    <header>
      <div className="myra-utilities">
        {page !== 'home' ? <button type="button" onClick={() => open('home')}>← {home[lang]}</button>
          : <strong>{pair('Welcome to MYRA','मायरासोबत शिकूया')[lang]}</strong>}
        <div role="group" aria-label={words.language[lang]}>
          {(['en','mr'] as const).map(code => <button type="button" key={code} lang={code}
            aria-pressed={lang === code} onClick={() => setLang(code)}>{code === 'en' ? 'English' : 'मराठी'}</button>)}
        </div>
      </div>
      <p className="myra-sample">{pair('Sample dashboard · Ungraded · No student records','नमुना पान · गुण नाहीत · विद्यार्थ्यांच्या नोंदी नाहीत')[lang]}</p>
      <h1 tabIndex={-1} ref={heading}>{pages[page][lang]}</h1>
    </header>
    {page === 'revision' && <RevisionCentre {...study}/>}
    {page === 'practice' && <ExamPreparation {...study}/>}
    {page === 'home' && <>
      <nav className="study-grid" aria-label={pair('Quick links','झटपट पर्याय')[lang]}>
        {shortcuts.map(([target,Icon]) => <button type="button" key={target}
          disabled={!ready && target !== 'cosmic'} onClick={() => visit(target)}>
          <Icon aria-hidden="true" size={32}/>{pages[target][lang]}
        </button>)}
      </nav>
      <section>
        <h2>{pair('Subjects','विषय')[lang]}</h2>
        {ready ? <div className="study-grid">{subjects.map((group,subject) =>
          <button type="button" key={subject} onClick={() => { change({...first,subject}); visit('revision'); }}>
            {group[0][0].subject[lang]}
            <small>{group.map(c => c[0].chapter[lang]).join(' · ')}</small>
          </button>)}</div> : <StudyNotice {...study}/>}
      </section>
      <div className="study-grid">
        <section className="myra-goal">
          <h2>{pair('Recently opened here','या पानावर अलीकडे पाहिलेले')[lang]}</h2>
          {recent && ready && lesson ? <>
            <p>{pages[recent][lang]} · {lesson.title[lang]}</p>
            <button type="button" onClick={() => visit(recent)}>{pair('Reopen topic','घटक पुन्हा उघडा')[lang]}</button>
          </> : <p>{pair('No recent topic available.','अलीकडील घटक उपलब्ध नाही.')[lang]}</p>}
        </section>
        <ProgressSummary lang={lang}/>
      </div>
    </>}
  </main>;
}
