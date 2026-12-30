import React from 'react';
import { SolarGuidancePanel } from './SolarGuidancePanel';
import { SolarSystemBuilder } from './SolarSystemBuilder';
import type { SolarGuidance } from './solarGuidanceState';
import type { Language } from './solarState';

interface Props {
  guidance: SolarGuidance;
  lang: Language;
  onExit: () => void;
}

// Create guidance once outside rendering. Release it on host replacement and
// dispose the original mission owner when leaving that mission. The host loads mission.css.
export function SolarGuidedMission({ guidance, lang, onExit }: Props) {
  return <>
    <SolarGuidancePanel guidance={guidance} lang={lang}/>
    <SolarSystemBuilder mission={guidance.mission} lang={lang} onExit={onExit}/>
  </>;
}
