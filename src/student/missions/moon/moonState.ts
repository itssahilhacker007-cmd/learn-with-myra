import { createMissionOwner, type MissionSnapshot } from '../missionState';
import { positions } from './moonGeometry';
import { prompts, type Prompt } from './moonContent';

export type Experiment = Readonly<{ position: number; prompt: Prompt | null }>;
export type MoonAction = 'previous' | 'next' | 'reset' | 'close' | Prompt;
const initial = (): Experiment => Object.freeze({ position: 1, prompt: null });

export function createMoonMission(eligible: boolean) {
  const owner = createMissionOwner(eligible);
  let current = initial();
  const observers = new Set<{ notify: () => void }>();
  let busy = false;
  let released = false;

  // Only pause (close prompt) and terminal cleanup (reset) can supersede a pass.
  // Neither can add work again, so at most three finite passes share one call frame.
  function publish(position: number, prompt: Prompt | null) {
    if (current.position === position && current.prompt === prompt) return false;
    current = Object.freeze({ position, prompt });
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
      publish(1, null);
      if (!busy) observers.clear();
    }
  }
  const detach = owner.subscribe(synchronize);
  synchronize();

  let authorizing = false;
  function apply(action: MoonAction, expected: Experiment, view: MissionSnapshot, isCurrent: () => boolean) {
    if (released || busy || authorizing || typeof action !== 'string' || typeof isCurrent !== 'function') return false;
    if (!['previous', 'next', 'reset', 'close', ...prompts].includes(action)) return false;
    if (owner.snapshot() !== view || view.phase !== 'active' || current !== expected) return false;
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
      case 'reset': return publish(1, null);
      case 'close': return publish(position, null);
      default: return publish(position, action);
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

export type MoonSession = ReturnType<typeof createMoonMission>;
