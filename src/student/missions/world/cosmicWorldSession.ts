import { createNightSkyObservatory } from '../observatory/observatoryState';
import { createLightLaboratory } from '../light/lightState';
import { createSolarMission, type SolarMission } from '../solar/solarState';
import { createSolarGuidance } from '../solar/solarGuidanceState';
import { choices, type GuidanceId } from '../solar/solarGuidanceContent';
import { createPlanetExploration } from '../planets/planetState';
import { createMoonMission } from '../moon/moonState';
import { createAsteroidExplorer } from '../asteroids/asteroidState';
import { createSatelliteStation } from '../satellite/satelliteState';
import { createCosmicClassification } from '../classification/classificationState';
import { createChallenge } from '../challenge/challengeState';
import { destination, type Destination } from './cosmicWorldContent';
import type { MissionOwner } from '../missionState';

function ordinary<K extends Destination, S extends { owner: MissionOwner; release: () => void }>(id: K, session: S) {
  return Object.freeze({ id, session, owner: session.owner, release: session.release });
}

// Ownership transfers here even if the secondary guidance constructor fails.
export function attachGuidance(mission: SolarMission, inventory: readonly GuidanceId[]) {
  try {
    const guidance = createSolarGuidance(mission,inventory);
    return Object.freeze({
      id: 'solar' as const, session: mission, guidance, owner: mission.owner,
      release() {
        try { mission.owner.dispose(); } finally { guidance.release(); }
      },
    });
  } catch (error) {
    mission.owner.dispose();
    throw error;
  }
}

// Private demo factories only. No protected access or learner identifiers.
export function openDemo(id: Destination) {
  if (!destination(id)) throw new RangeError('Unsupported demo');
  switch (id) {
    case 'sky': return ordinary(id,createNightSkyObservatory(true));
    case 'light': return ordinary(id,createLightLaboratory(true));
    case 'solar': return attachGuidance(createSolarMission(true),choices);
    case 'planets': return ordinary(id,createPlanetExploration(true));
    case 'moon': return ordinary(id,createMoonMission(true));
    case 'asteroids': return ordinary(id,createAsteroidExplorer(true));
    case 'satellite': return ordinary(id,createSatelliteStation(true));
    case 'classification': return ordinary(id,createCosmicClassification(true));
    case 'preview': return ordinary(id,createChallenge(true));
    default: throw new RangeError('Unsupported demo');
  }
}

export type Demo = ReturnType<typeof openDemo>;
