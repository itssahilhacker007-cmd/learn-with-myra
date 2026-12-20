import React, { useSyncExternalStore } from 'react';
import { MissionShell } from '../MissionShell';
import { full, type Arrangement, type Language, type SolarMission } from './solarState';
import { PlanetControls } from './PlanetControls';
import { SolarScene } from './SolarScene';

const translations = {
  labels: { enter: 'सुरू करा', pause: 'थांबा', resume: 'पुढे सुरू ठेवा', complete: 'कृती पूर्ण करा',
    exit: 'बाहेर पडा', guidance: 'मार्गदर्शन', content: 'मांडणी' },
  statusText: { unavailable: 'कृती उपलब्ध नाही.', ready: 'सुरू करण्यासाठी तयार.', loading: 'तयारी सुरू आहे.',
    active: 'कृती सुरू आहे.', paused: 'कृती थांबवली आहे.', completing: 'कृती पूर्ण होत आहे.',
    completed: 'तुम्ही ही कृती पूर्ण केली.', disposed: 'कृती बंद केली आहे.' },
};

interface Props {
  mission: SolarMission;
  lang: Language;
  onExit: () => void;
}

// The host supplies the scoped mission.css and disposes the old owner before replacement.
export function solarPresentation({ mission, lang, onExit }: Props, draft: Arrangement): React.ComponentProps<typeof MissionShell> {
  const { owner } = mission;
  const mr = lang === 'mr';
  return {
    owner, lang, onExit, ...(mr ? translations : {}),
    title: mr ? 'सूर्यमाला तयार करा' : 'Solar System Builder',
    description: mr
      ? 'ग्रह आणि स्थान निवडा. मग ग्रह ठेवा. या प्रतिकृतीतील आकार आणि अंतरं प्रमाणानुसार नाहीत. रंग आणि रेषा फक्त संकेत आहेत.'
      : 'Choose a planet and a position, then place it. This model is not to scale. Colors and paths are illustrative.',
    actions: draft.reviewed && full(draft.slots) ? ['enter', 'pause', 'resume', 'complete'] : ['enter', 'pause', 'resume'],
    canComplete: () => mission.snapshot() === draft && draft.reviewed && full(draft.slots),
    onPending(pending) {
      if (pending.phase === 'loading') owner.act('loaded', pending);
      if (pending.phase === 'completing') owner.act('completed', pending);
    },
    children(isCurrent) {
      const view = owner.snapshot();
      return <div className="mission-layout">
        <SolarScene draft={draft} lang={lang}/>
        <div><PlanetControls draft={draft} lang={lang} act={action => mission.apply(action, draft, view, isCurrent)}/></div>
      </div>;
    },
  };
}

export function SolarSystemBuilder(props: Props) {
  const { subscribe, snapshot } = props.mission;
  const draft = useSyncExternalStore(subscribe, snapshot, snapshot);
  return <MissionShell {...solarPresentation(props, draft)}/>;
}
