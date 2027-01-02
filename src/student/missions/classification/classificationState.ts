import { createMissionOwner, type MissionSnapshot } from '../missionState';
import { findObject, groups, objects, type Group, type ObjectId } from './classificationObjects';
import { prompts, type Prompt } from './classificationContent';

type Memberships = Readonly<Record<ObjectId, Group | null>>;
export type Arrangement = Readonly<{
  members: Memberships;
  selected: ObjectId | null;
  prompt: Prompt | null;
  review: boolean;
  canUndo: boolean;
}>;
export type Operation = ['select', ObjectId] | ['place', Group] | ['prompt', Prompt]
  | ['clear' | 'remove' | 'undo' | 'reset' | 'review' | 'edit' | 'close'];

export const historyLimit = 20;
const empty = Object.freeze(Object.fromEntries(objects.map(item => [item.id, null]))) as Memberships;
const initial = (): Arrangement => Object.freeze({
  members: empty, selected: null, prompt: null, review: false, canUndo: false,
});

export function membersOf(draft: Arrangement, destination: Group | null) {
  return objects.filter(item => draft.members[item.id] === destination);
}

export function canReset(draft: Arrangement) {
  return !draft.review && (draft.selected !== null || draft.prompt !== null || draft.canUndo ||
    objects.some(item => draft.members[item.id] !== null));
}

export function createCosmicClassification(eligible: boolean) {
  const owner = createMissionOwner(eligible);
  let current = initial();
  const history: Memberships[] = [];
  const observers = new Set<{ notify: () => void }>();
  let busy = false;
  let released = false;
  let authorizing = false;

  function publish(next: Arrangement) {
    current = Object.freeze(next);
    // Only pause and terminal cleanup may supersede a pass. Deliver the latest
    // state to a fresh finite cohort before clearing terminal subscriptions.
    if (busy) return true;
    busy = true;
    try {
      let pass: Arrangement;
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
      history.length = 0;
      if (current.review || canReset(current)) publish(initial());
      if (!busy) observers.clear();
    }
  }
  const detach = owner.subscribe(synchronize);
  synchronize();

  // Keep the inspected card selected across moves, removal and Undo. Restore
  // membership only, never the snapshot token captured by an old callback.
  function move(destination: Group | null) {
    const { selected, members } = current;
    if (!selected || members[selected] === destination) return false;
    history.push(members);
    if (history.length > historyLimit) history.shift();
    return publish({ ...current, members: Object.freeze({ ...members, [selected]: destination }), canUndo: true });
  }

  // Primitive positional arguments avoid reading caller-owned action properties.
  function apply(expected: Arrangement, view: MissionSnapshot, isCurrent: () => boolean, ...args: Operation) {
    const [kind, value] = args;
    const arity = kind === 'select' || kind === 'place' || kind === 'prompt' ? 2 : 1;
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
    if (current.review) return kind === 'edit' && publish({ ...current, review: false });
    switch (kind) {
      case 'select': {
        const item = findObject(value);
        return !!item && item.id !== current.selected && publish({ ...current, selected: item.id });
      }
      case 'clear': return current.selected !== null && publish({ ...current, selected: null });
      case 'place': {
        const group = groups.find(key => key === value);
        return !!group && move(group);
      }
      case 'remove': return move(null);
      case 'undo': {
        const members = history.pop();
        return !!members && publish({ ...current, members, canUndo: history.length > 0 });
      }
      case 'reset':
        if (!canReset(current)) return false;
        history.length = 0;
        return publish(initial());
      case 'review': return publish({ ...current, review: true });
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

export type ClassificationSession = ReturnType<typeof createCosmicClassification>;
