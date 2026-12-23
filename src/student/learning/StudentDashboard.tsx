import React, { useLayoutEffect, useRef, useState, useSyncExternalStore } from 'react';
import { BookOpen, ClipboardList, Orbit, Presentation, ChartColumn } from 'lucide-react';
import { ClassroomPresentation } from '../classroom/presentation/ClassroomPresentation';
import { pair, words, type Language } from '../classroom/presentation/presentationContent';
import { CosmicAdventureWorld } from '../missions/world/CosmicAdventureWorld';
import { createCosmicWorld, syntheticDemo, type CosmicWorld } from '../missions/world/cosmicWorldState';
import { RevisionCentre, StudyNotice } from './Study';
import { ExamPreparation } from './ExamPreparation';
import { allowed, bindNavigation, destinations, landing, type Page, type Travel } from './previewNavigation';
import { ProgressPresentation, ProgressSummary } from './ProgressPresentation';
import { first, material, subjects, type Availability } from './topics';

const pages = {
  home: pair('What would you like to explore?', 'आज काय पाहूया?'),
  revision: pair('Revision Centre','उजळणी केंद्र'),
  practice: pair('Exam preparation','परीक्षेची तयारी'),
  classroom: words.classroom,
  progress: pair('My progress','माझी प्रगती'),
  cosmic: pair('Cosmic Adventure','अंतराळ सफर'),
};
const shortcuts = [
  ['revision',BookOpen], ['practice',ClipboardList], ['classroom',Presentation], ['cosmic',Orbit], ['progress',ChartColumn],
] as const;
const draft = pair('Grade 5 · Ungraded textbook preview · Draft notes and translations awaiting approval',
  'इयत्ता पाचवी · गुण न देणारा नमुना · टिपणे आणि भाषांतर यांना अद्याप मान्यता मिळालेली नाही');
const dashboard = pair('Dashboard','मुख्य पान');

type BarProps = { page: Page; lang: Language; ready: boolean; go: (target: Travel) => void };
function Navigation({ page, lang, ready, go }: BarProps) {
  return <nav className="study-nav" lang={lang} aria-label={pair('Student navigation','विद्यार्थी मार्गदर्शन')[lang]}>
    {page !== 'home' && <button type="button" onClick={() => go('back')}><span aria-hidden="true">← </span>{pair('Back','मागे')[lang]}</button>}
    {destinations.map(target => <button type="button" key={target} data-page={target}
      aria-current={page === target ? 'page' : undefined}
      disabled={!allowed(target,ready) && target !== page} onClick={() => go(target)}>
      {(target === 'home' ? dashboard : pages[target])[lang]}
    </button>)}
  </nav>;
}

export function focusDestination(node: HTMLElement | null, restore?: Page) {
  const previous = restore && node?.querySelector<HTMLButtonElement>(
    '[data-page="' + restore + '"]:not(:disabled)');
  (previous || node?.querySelector<HTMLElement>('[data-heading]') || node)?.focus();
}

type AdventureProps = Omit<BarProps,'go'> & { go: ReturnType<typeof bindNavigation>; restore?: Page };
function Adventure(props: AdventureProps) {
  const { lang } = props;
  const [world, setWorld] = useState<CosmicWorld>();
  useLayoutEffect(() => {
    const instance = createCosmicWorld(syntheticDemo,lang);
    setWorld(instance);
    return () => instance.dispose();
  }, [lang]);
  return world ? <WorldPreview {...props} world={world}/> : null;
}

function WorldPreview({ world, go, ready, restore }: AdventureProps & { world: CosmicWorld }) {
  const view = useSyncExternalStore(world.subscribe,world.snapshot,world.snapshot);
  const root = useRef<HTMLElement>(null);
  // Wait for the map to mount. Mission entry and Exit manage their own focus.
  useLayoutEffect(() => { focusDestination(root.current,restore); }, [world,restore]);
  return <main className="study-shell" ref={root} tabIndex={-1} lang={view.lang} aria-label={pages.cosmic[view.lang]}>
    {!view.active && <Navigation page="cosmic" lang={view.lang} ready={ready}
      go={target => go(target,world,view)}/>}
    <CosmicAdventureWorld world={world}/>
  </main>;
}

// A self-contained sample, without production routing or student data.
export function StudentDashboard({ initialLanguage, availability = 'ready' }: {
  initialLanguage?: Language; availability?: Availability;
}) {
  const [lang, setLang] = useState<Language>(initialLanguage === 'mr' ? 'mr' : 'en');
  const [route, open] = useState(landing);
  const { page } = route;
  const [selection, change] = useState(first);
  const [recent, remember] = useState<'revision' | 'practice' | 'classroom'>();
  const root = useRef<HTMLElement>(null);
  const ready = availability === 'ready';
  const lesson = material(selection);
  const binding = { route, ready, lang };
  const current = useRef<typeof binding | null>(null);
  useLayoutEffect(() => {
    current.current = binding;
    return () => { current.current = null; };
  }, [binding]);
  useLayoutEffect(() => {
    focusDestination(root.current,route.restore);
  }, [route]);
  const go = bindNavigation(binding,current,(next,code) => {
    if (next.page === 'classroom' || next.page === 'revision' || next.page === 'practice') remember(next.page);
    setLang(code);
    open(next);
  });
  const study = { lang, selection, availability, change: (next: typeof selection) => {
    if (current.current === binding && ready) change(next);
  }};
  const bar = { page, lang, ready, go };
  if (page === 'cosmic') return <Adventure {...bar} restore={route.restore}/>;
  return <main className="study-shell" ref={root} tabIndex={-1} lang={lang} aria-label={pages[page][lang]}>
    {page !== 'home' && <Navigation {...bar}/>}
    {page === 'classroom' && <ClassroomPresentation lesson={lesson} initialLanguage={lang} sampleTeacher previewLabel={draft}
      onLanguageChange={code => { if (current.current === binding) setLang(code); }}
      condition={ready ? 'ready' : availability === 'loading' ? 'loading' : availability === 'empty' ? 'empty' : 'recoverable'}/>}
    {page !== 'classroom' && <div className="myra-class-preview myra-learning">
      <header>
        <div className="myra-utilities">
          {page === 'home' && <strong>{pair('Welcome to MYRA','मायरासोबत शिकूया')[lang]}</strong>}
          <div role="group" aria-label={words.language[lang]}>
            {(['en','mr'] as const).map(code => <button type="button" key={code} lang={code}
              aria-pressed={lang === code} onClick={() => { if (current.current === binding) setLang(code); }}>{code === 'en' ? 'English' : 'मराठी'}</button>)}
          </div>
        </div>
        <p className="myra-sample">{pair('Sample dashboard · Ungraded · No student records','नमुना पान · गुण नाहीत · विद्यार्थ्यांच्या नोंदी नाहीत')[lang]}</p>
        <p>{draft[lang]}</p>
        <h1 tabIndex={-1} data-heading="">{pages[page][lang]}</h1>
      </header>
      {page === 'progress' && <>
        {ready && lesson && <p className="myra-context">
          {pair('Preview selection','नमुन्यातील निवड')[lang]} · {lesson.subject[lang]} / {lesson.chapter[lang]}
        </p>}
        <ProgressPresentation lang={lang}/>
      </>}
      {page === 'revision' && <RevisionCentre {...study}/>}
      {page === 'practice' && <ExamPreparation {...study}/>}
      {page === 'home' && <>
        <nav className="study-grid" aria-label={pair('Quick links','झटपट पर्याय')[lang]}>
          <button type="button" aria-current="page" data-page="home" onClick={() => go('home')}>{dashboard[lang]}</button>
          {shortcuts.map(([target,Icon]) => <button type="button" key={target} data-page={target}
            disabled={!allowed(target,ready)} onClick={() => go(target)}>
            <Icon aria-hidden="true" size={32}/>{pages[target][lang]}
          </button>)}
        </nav>
        <section>
          <h2>{pair('Subjects','विषय')[lang]}</h2>
          {ready ? <div className="study-grid">{subjects.map((group,subject) =>
            <button type="button" key={subject}
                aria-label={group[0][0].subject[lang] + ' · ' + pages.revision[lang] + ' · ' + group.map(c => c[0].chapter[lang]).join(', ')}
                onClick={() => { if (go('revision')) change({...first,subject}); }}>
              {group[0][0].subject[lang]}
              <small>{group.map(c => c[0].chapter[lang]).join(' · ')}</small>
            </button>)}</div> : <StudyNotice {...study}/>}
        </section>
        <div className="study-grid">
          <section className="myra-goal">
            <h2>{pair('Recently opened here','या पानावर अलीकडे पाहिलेले')[lang]}</h2>
            {recent && ready && lesson ? <>
              <p>{pages[recent][lang]} · {lesson.title[lang]}</p>
              <button type="button" aria-label={[pair('Reopen topic','घटक पुन्हा उघडा')[lang],pages[recent][lang],lesson.title[lang]].join(' · ')} onClick={() => go(recent)}>{pair('Reopen topic','घटक पुन्हा उघडा')[lang]}</button>
            </> : <p>{pair('No recent topic available.','अलीकडील घटक उपलब्ध नाही.')[lang]}</p>}
          </section>
          <ProgressSummary lang={lang}/>
        </div>
      </>}
    </div>}
  </main>;
}
