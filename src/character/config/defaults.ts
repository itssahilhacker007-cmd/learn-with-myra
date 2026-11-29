import type { CharacterConfig } from './types';

/** Model-independent starting values; imported profiles supply all asset and rig data. */
export const renderingDefaults: Pick<CharacterConfig,
  'camera' | 'lighting' | 'render' | 'physics' | 'idle' | 'behaviour' | 'lipSync' | 'materialTuning'
> = {
  materialTuning: {},
  camera: { targetBone: '', targetOffset: 0, distance: 20, fov: 35, heightOffset: 0,
    parallax: 0.02, minDistance: 5, maxDistance: 60 },
  lighting: {
    keyIntensity: 2, keyColor: 0xffffff, keyAzimuth: 35, keyElevation: 40,
    fillIntensity: 1, fillColor: 0xffffff, fillAzimuth: -40, fillElevation: 20,
    rimIntensity: 1, rimColor: 0xffffff, rimAzimuth: 160, rimElevation: 35,
    hairLightIntensity: 0.5, hairLightColor: 0xffffff,
    frontFillIntensity: 0.5, frontFillColor: 0xffffff,
    ambientIntensity: 0.7, ambientSkyColor: 0xffffff, ambientGroundColor: 0x888888,
    environmentIntensity: 0.5,
    face: { keyAzimuth: 25, keyElevation: 30, keyIntensity: 1, keyColor: 0xffffff,
      fillIntensity: 0.5, fillColor: 0xffffff, topIntensity: 0.3, topColor: 0xffffff,
      rimIntensity: 0.3, rimColor: 0xffffff, bounceIntensity: 0.2, bounceColor: 0xffffff },
    shadow: { enabled: true, mapSize: 1024, radius: 2, bias: -0.0001, normalBias: 0.02, opacity: 0.3 },
  },
  render: { exposure: 1, toneMapping: 'neutral', bloom: { enabled: false, strength: 0, radius: 0, threshold: 1 },
    antialias: true, maxPixelRatio: 2, targetFps: 60 },
  physics: { frequency: 60, maxSubSteps: 3, gravity: 9.8, globalAmplitude: 1,
    groups: {}, fallback: { match: [], amplitude: 0.5, stiffness: 0.5, damping: 0.5 } },
  idle: { breathRate: 0.25, breathDepth: 0.01, swayRate: 0.15, swayAmount: 0.01,
    postureIntervalMin: 15, postureIntervalMax: 30, blinkIntervalMin: 3, blinkIntervalMax: 6,
    doubleBlinkChance: 0.1, saccadeIntervalMin: 1, saccadeIntervalMax: 3 },
  behaviour: { intervalMin: 15, intervalMax: 30, noRepeatWindow: 3, busyIntervalScale: 2 },
  lipSync: { attack: 0.5, release: 0.2, gain: 1, noiseFloor: 0.02, maxWeight: 0.8, visemeBlendRate: 10 },
};
