import { createMissionOwner, type MissionSnapshot } from '../missionState';
import { adjacentStep } from './asteroidGeometry';
import { asteroids, findAsteroid, type AsteroidId } from './asteroidInventory';
import { prompts, type Prompt } from './asteroidContent';

export type Exploration = Readonly<{
  selected: AsteroidId | null;
  positions: Readonly<Record<AsteroidId, number>>;
  comparison: boolean;
  prompt: Prompt | null;
}>;
export type Operation = ['select', AsteroidId] | ['prompt', Prompt]
  | ['clear' | 'next' | 'previous' | 'compare' | 'reset' | 'close'];

const start = Object.freeze({ 'asteroid-a': 1, 'asteroid-b': 1, 'asteroid-c': 1, 'asteroid-d': 1 });
const initial = (): Exploration => Object.freeze({
  selected: null, positions: start, comparison: false, prompt: null,
});

export function canReset(draft: Exploration) {
  return draft.selected !== null || draft.prompt !== null || draft.comparison ||
    asteroids.some(item => draft.positions[item.id] !== 1);
}

export function createAsteroidExplorer(eligible: boolean) {
  const owner = createMissionOwner(eligible);
  let current = initial();
  const observers = new Set<{ notify: () => void }>();
  let busy = false;
  let released = false;
  let authorizing = false;

  function publish(next: Exploration) {
    current = Object.freeze(next);
    // Only pause and terminal cleanup may supersede a pass. Deliver the latest
    // state to a fresh finite cohort before clearing terminal subscriptions.
    if (busy) return true;
    busy = true;
    try {
      let pass: Exploration;
      do {
        pass = current;
        for (const entry of [...observers]) {
          if (pass !== current) break;
          if (!observers.has(entry)) continue;
          try { entry.notify(); } catch { /* Isolate observers from cleanup. */ }
        }
      } while (pass !== current);
    } finally {
      busy = false;
      if (released) observers.clear();
    }
    return true;
  }

  function synchronize() {
    const { phase } = owner.snapshot();
    if (phase === 'paused' && current.prompt) publish({ ...current, prompt: null });
    if (!released && ['unavailable', 'completing', 'completed', 'disposed'].includes(phase)) {
      released = true;
      detach();
      if (canReset(current)) publish(initial());
      if (!busy) observers.clear();
    }
  }
  const detach = owner.subscribe(synchronize);
  synchronize();

  // Primitive positional arguments avoid reading caller-owned action properties.
  function apply(expected: Exploration, view: MissionSnapshot, isCurrent: () => boolean, ...args: Operation) {
    const [kind, value] = args;
    const arity = kind === 'select' || kind === 'prompt' ? 2 : 1;
    if (args.length !== arity || typeof kind !== 'string' || busy || authorizing || released) return false;
    const authorized = () => !released && current === expected && owner.snapshot() === view && view.phase === 'active';
    if (!authorized() || typeof isCurrent !== 'function') return false;
    authorizing = true;
    try {
      if (isCurrent() !== true) return false;
    } catch {
      return false;
    } finally {
      authorizing = false;
    }
    if (!authorized()) return false;
    if (kind === 'prompt') {
      const prompt = prompts.find(key => key === value);
      return !!prompt && current.prompt !== prompt && publish({ ...current, prompt });
    }
    if (kind === 'close') return current.prompt !== null && publish({ ...current, prompt: null });
    const { comparison, selected, positions } = current;
    switch (kind) {
      case 'select': {
        const target = findAsteroid(value);
        return !!target && target.id !== selected && publish({ ...current, selected: target.id });
      }
      case 'clear': return selected !== null && publish({ ...current, selected: null });
      case 'compare': return publish({ ...current, comparison: !comparison });
      case 'next':
      case 'previous': {
        if (selected === null) return false;
        const step = adjacentStep(positions[selected], kind);
        return publish({ ...current, positions: Object.freeze({ ...positions, [selected]: step }) });
      }
      case 'reset': return canReset(current) && publish(initial());
      default: return false;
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

export type AsteroidSession = ReturnType<typeof createAsteroidExplorer>;
