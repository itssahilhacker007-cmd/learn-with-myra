import React, { useSyncExternalStore } from 'react';
import { MissionShell } from '../MissionShell';
import { ClassificationGroups } from './ClassificationGroups';
import { ObjectCollection } from './ObjectCollection';
import { guidance, labels, marathiShell, prompts } from './classificationContent';
import type { Language } from './classificationObjects';
import { canReset, type Arrangement, type Operation, type ClassificationSession } from './classificationState';

interface Props {
  session: ClassificationSession;
  lang: Language;
  onExit: () => void;
}

export function classificationControls(session: ClassificationSession, isCurrent: () => boolean, draft: Arrangement) {
  const view = session.owner.snapshot();
  return (...args: Operation) => session.apply(draft, view, isCurrent, ...args);
}

function Workspace({ session, lang, isCurrent }: Omit<Props, 'onExit'> & { isCurrent: () => boolean }) {
  const draft = useSyncExternalStore(session.subscribe, session.snapshot, session.snapshot);
  const act = classificationControls(session, isCurrent, draft);
  const { prompt, review } = draft;
  return <div className="classification-workspace">
    {!review && <ObjectCollection lang={lang} draft={draft} act={act}/>}
    <ClassificationGroups lang={lang} draft={draft}/>
    <div className="mission-actions">
      <button type="button" onClick={() => act(review ? 'edit' : 'review')}>
        {review ? labels.edit[lang] : labels.review[lang]}
      </button>
      {!review && <>
        <button type="button" className="mission-exit" disabled={!draft.canUndo}
          onClick={() => act('undo')}>{labels.undo[lang]}</button>
        <button type="button" className="mission-exit" disabled={!canReset(draft)}
          onClick={() => act('reset')}>{labels.reset[lang]}</button>
      </>}
    </div>
    <aside>
      <h3>{labels.help[lang]}</h3>
      <div className="mission-actions">
        {prompts.map(key => <button key={key} type="button" aria-pressed={prompt === key}
          onClick={() => act('prompt', key)}>{labels[key][lang]}</button>)}
      </div>
      <div role="status" aria-atomic="true">{prompt && <p>{guidance[prompt][lang]}</p>}</div>
      {prompt && <div className="mission-actions">
        <button type="button" className="mission-exit" onClick={() => act('close')}>{labels.close[lang]}</button>
      </div>}
    </aside>
  </div>;
}

export function classificationPresentation({ session, lang, onExit }: Props): React.ComponentProps<typeof MissionShell> {
  const { owner } = session;
  return {
    owner, lang, onExit, ...(lang === 'mr' ? marathiShell : {}),
    title: labels.title[lang],
    description: [labels.intro, labels.goal, labels.instructions, labels.model].map(item => item[lang]).join(' '),
    actions: ['enter', 'pause', 'resume', 'complete'],
    onPending(view) {
      if (view.phase === 'loading') owner.act('loaded', view);
      if (view.phase === 'completing') owner.act('completed', view);
    },
    children: isCurrent => <Workspace session={session} lang={lang} isCurrent={isCurrent}/>,
  };
}

// The host loads mission.css and classification.css and creates one session outside render.
// Invalidate on access loss. Release before replacement or teardown and never reuse.
export function CosmicClassification(props: Props) {
  return <div className="classification-mission"><MissionShell {...classificationPresentation(props)}/></div>;
}
