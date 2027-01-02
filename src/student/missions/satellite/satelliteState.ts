import { createMissionOwner, type MissionSnapshot } from '../missionState';
import { positions } from './satelliteGeometry';
import { applications, prompts, type Application, type Prompt } from './satelliteContent';

export type Experiment = Readonly<{ position: number; application: Application; prompt: Prompt | null }>;
export type SatelliteAction = 'previous' | 'next' | 'reset' | 'close' | Application | Prompt;
const initial = (): Experiment => Object.freeze({ position: 1, application: applications[0], prompt: null });

export function createSatelliteStation(eligible: boolean) {
  const owner = createMissionOwner(eligible);
  let current = initial();
  const observers = new Set<{ notify: () => void }>();
  let busy = false;
  let released = false;

  // Only pause (close prompt) and terminal cleanup (reset) can supersede a pass.
  // Neither can add work again, so at most three finite passes share one call frame.
  function publish(position: number, prompt: Prompt | null, application = current.application) {
    if (current.position === position && current.prompt === prompt && current.application === application) return false;
    current = Object.freeze({ position, prompt, application });
    if (busy) return true;
    busy = true;
    try {
      let pass: Experiment;
      do {
        pass = current;
        for (const observer of [...observers]) {
          if (current !== pass) break;
          if (!observers.has(observer)) continue;
          try { observer.notify(); } catch { /* Continue delivery and terminal cleanup. */ }
        }
      } while (current !== pass);
    } finally {
      busy = false;
      if (released) observers.clear();
    }
    return true;
  }

  function synchronize() {
    const { phase } = owner.snapshot();
    if (phase === 'paused') publish(current.position, null);
    if (!released && ['unavailable', 'completing', 'completed', 'disposed'].includes(phase)) {
      released = true;
      detach();
      publish(1, null, applications[0]);
      if (!busy) observers.clear();
    }
  }
  const detach = owner.subscribe(synchronize);
  synchronize();

  let authorizing = false;
  function apply(action: SatelliteAction, expected: Experiment, view: MissionSnapshot, isCurrent: () => boolean) {
    if (released || busy || authorizing || typeof action !== 'string' || typeof isCurrent !== 'function') return false;
    if (owner.snapshot() !== view || view.phase !== 'active' || current !== expected) return false;
    const application = applications.find(key => key === action);
    const guidance = prompts.find(key => key === action);
    if (!application && !guidance && !['previous', 'next', 'reset', 'close'].includes(action)) return false;
    authorizing = true;
    try {
      if (isCurrent() !== true) return false;
    } catch {
      return false;
    } finally {
      authorizing = false;
    }
    if (released || owner.snapshot() !== view || view.phase !== 'active' || current !== expected) return false;
    const { position, prompt } = current;
    switch (action) {
      case 'previous': return publish(position === 1 ? positions.length : position - 1, prompt);
      case 'next': return publish(position % positions.length + 1, prompt);
      case 'reset': return publish(1, null, applications[0]);
      case 'close': return publish(position, null);
      default: return application ? publish(position, prompt, application)
        : guidance !== undefined && publish(position, guidance);
    }
  }

  return Object.freeze({
    owner, apply, snapshot: () => current, release: owner.dispose,
    subscribe(notify: () => void) {
      const entry = { notify };
      if (!released) observers.add(entry);
      return () => { observers.delete(entry); };
    },
  });
}

export type SatelliteSession = ReturnType<typeof createSatelliteStation>;
