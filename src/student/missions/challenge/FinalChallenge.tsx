import React, { useLayoutEffect, useRef, useSyncExternalStore } from 'react';
import { MissionShell } from '../MissionShell';
import { ChallengeCard } from './ChallengeCard';
import { ChallengeNavigation } from './ChallengeNavigation';
import { ChallengeOverview } from './ChallengeOverview';
import { ChallengeReview } from './ChallengeReview';
import { cards, type Language } from './challengeExamples';
import { copy, marathiShell } from './challengeContent';
import type { ChallengeSession, Operation, Preview } from './challengeState';

interface Props {
  session: ChallengeSession;
  lang: Language;
  onExit: () => void;
}

export function challengeControls(session: ChallengeSession, isCurrent: () => boolean, draft: Preview) {
  const view = session.owner.snapshot();
  return (...args: Operation) => session.apply(draft,view,isCurrent,...args);
}

function Workspace({ session, lang, isCurrent }: Omit<Props, 'onExit'> & { isCurrent: () => boolean }) {
  const draft = useSyncExternalStore(session.subscribe,session.snapshot,session.snapshot);
  const act = challengeControls(session,isCurrent,draft);
  const index = cards.findIndex(card => card.id === draft.current);
  const heading = useRef<HTMLHeadingElement>(null);
  useLayoutEffect(() => {
    if (session.owner.snapshot().phase === 'active' && session.snapshot() === draft) heading.current?.focus();
  }, [session, draft.current, draft.review]);
  const panel = { draft, lang, act };
  return <div className="challenge-workspace">
    <h3 tabIndex={-1} ref={heading}>{draft.review ? copy.summary[lang] :
      [copy.card[lang],index+1,'/',cards.length,'·',cards[index].title[lang]].join(' ')}</h3>
    {draft.review ? <ChallengeReview {...panel}/> : <div className="challenge-columns">
      <ChallengeCard {...panel}/>
      <ChallengeNavigation {...panel}/>
    </div>}
  </div>;
}

export function challengePresentation({ session, lang, onExit }: Props): React.ComponentProps<typeof MissionShell> {
  const { owner } = session;
  return {
    owner, lang, onExit,
    ...(lang === 'mr' ? marathiShell : { labels: { complete: 'Finish preview' },
      statusText: { completed: 'Preview finished.' } }),
    title: copy.title[lang],
    description: [copy.notice,copy.welcome,copy.instructions].map(text => text[lang]).join(' '),
    actions: ['enter','pause','resume','complete'],
    onPending(view) {
      if (view.phase === 'loading') owner.act('loaded',view);
      if (view.phase === 'completing') owner.act('completed',view);
    },
    children: isCurrent => <Workspace session={session} lang={lang} isCurrent={isCurrent}/>,
  };
}

// The host owns one fresh session per preview. Load mission.css and challenge.css,
// invalidate on access loss and release before replacement or unmount.
export function FinalChallenge(props: Props) {
  const { owner } = props.session;
  const view = useSyncExternalStore(owner.subscribe,owner.snapshot,owner.snapshot);
  return <div className="challenge-preview" lang={props.lang}>
    <MissionShell {...challengePresentation(props)}/>
    {view.phase === 'ready' && <ChallengeOverview lang={props.lang}/>}
  </div>;
}
