import { createMissionOwner, type MissionSnapshot } from '../missionState';
import { findTarget, type TargetId } from './observatoryObjects';
import { prompts, type Prompt } from './observatoryContent';

export type Observation = Readonly<{
  selected: TargetId | null;
  comparison: readonly TargetId[];
  overlay: boolean;
  prompt: Prompt | null;
}>;
export type Operation = ['select' | 'remove', TargetId] | ['prompt', Prompt]
  | ['clear' | 'add' | 'clearPair' | 'toggle' | 'reset' | 'close'];

const empty: readonly TargetId[] = Object.freeze([]);
const initial = (): Observation => Object.freeze({
  selected: null, comparison: empty, overlay: false, prompt: null,
});

export function canReset(draft: Observation) {
  return draft.selected !== null || draft.prompt !== null || draft.overlay || draft.comparison.length > 0;
}

export function canAdd({ selected, comparison }: Observation) {
  return selected !== null && comparison.length < 2 && !comparison.includes(selected);
}

export function createNightSkyObservatory(eligible: boolean) {
  const owner = createMissionOwner(eligible);
  let current = initial();
  const observers = new Set<{ notify: () => void }>();
  let busy = false;
  let released = false;
  let authorizing = false;

  function publish(next: Observation) {
    current = Object.freeze(next);
    // Only pause and terminal cleanup may supersede a pass. Deliver the latest
    // state to a fresh finite cohort before clearing terminal subscriptions.
    if (busy) return true;
    busy = true;
    try {
      let pass: Observation;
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
  function apply(expected: Observation, view: MissionSnapshot, isCurrent: () => boolean, ...args: Operation) {
    const [kind, value] = args;
    const arity = kind === 'select' || kind === 'remove' || kind === 'prompt' ? 2 : 1;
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
    const { comparison, selected } = current;
    switch (kind) {
      case 'select': {
        const target = findTarget(value);
        return !!target && target.id !== selected && publish({ ...current, selected: target.id });
      }
      case 'clear': return selected !== null && publish({ ...current, selected: null });
      case 'add':
        return selected !== null && canAdd(current) &&
          publish({ ...current, comparison: Object.freeze([...comparison, selected]) });
      case 'remove': {
        const target = findTarget(value);
        if (!target || !comparison.includes(target.id)) return false;
        return publish({ ...current, comparison: Object.freeze(comparison.filter(id => id !== target.id)) });
      }
      case 'clearPair': return comparison.length > 0 && publish({ ...current, comparison: empty });
      case 'toggle': return publish({ ...current, overlay: !current.overlay });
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

export type ObservatorySession = ReturnType<typeof createNightSkyObservatory>;
