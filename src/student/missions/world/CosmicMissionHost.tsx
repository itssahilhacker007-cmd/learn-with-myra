import React from 'react';
import { NightSkyObservatory } from '../observatory/NightSkyObservatory';
import { LightLaboratory } from '../light/LightLaboratory';
import { SolarGuidedMission } from '../solar/SolarGuidedMission';
import { PlanetExploration } from '../planets/PlanetExploration';
import { MoonMission } from '../moon/MoonMission';
import { AsteroidExplorer } from '../asteroids/AsteroidExplorer';
import { SatelliteStation } from '../satellite/SatelliteStation';
import { CosmicClassification } from '../classification/CosmicClassification';
import { FinalChallenge } from '../challenge/FinalChallenge';
import type { Demo } from './cosmicWorldSession';
import type { Language } from './cosmicWorldContent';

export function CosmicMissionHost({ demo, ...props }: { demo: Demo; lang: Language; onExit: () => void }) {
  switch (demo.id) {
    case 'sky': return <NightSkyObservatory session={demo.session} {...props}/>;
    case 'light': return <LightLaboratory lab={demo.session} {...props}/>;
    case 'solar': return <SolarGuidedMission guidance={demo.guidance} {...props}/>;
    case 'planets': return <PlanetExploration session={demo.session} {...props}/>;
    case 'moon': return <MoonMission session={demo.session} {...props}/>;
    case 'asteroids': return <AsteroidExplorer session={demo.session} {...props}/>;
    case 'satellite': return <SatelliteStation session={demo.session} {...props}/>;
    case 'classification': return <CosmicClassification session={demo.session} {...props}/>;
    case 'preview': return <FinalChallenge session={demo.session} {...props}/>;
  }
}
