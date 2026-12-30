import { createMissionOwner, type MissionSnapshot } from '../missionState';
import { cards, type CardId } from './challengeExamples';

export type Preview = Readonly<{
  current: CardId;
  choices: Readonly<Partial<Record<CardId, string>>>;
  marked: Readonly<Partial<Record<CardId, true>>>;
  review: boolean;
}>;
export type Operation = ['choose', string] | ['go' | 'revisit', CardId]
  | ['next' | 'previous' | 'mark' | 'clear' | 'review' | 'edit' | 'reset'];

const initial = (): Preview => Object.freeze({
  current: cards[0].id, choices: Object.freeze({}), marked: Object.freeze({}), review: false,
});

export function canReset(draft: Preview) {
  return draft.review || draft.current !== cards[0].id ||
    Object.keys(draft.choices).length > 0 || Object.keys(draft.marked).length > 0;
}

export function createChallenge(eligible: boolean) {
  const owner = createMissionOwner(eligible);
  let current = initial();
  const observers = new Set<{ notify: () => void }>();
  let busy = false;
  let released = false;
  let authorizing = false;

  function publish(next: Preview) {
    current = Object.freeze(next);
    // Only terminal cleanup may supersede a pass. Deliver the latest
    // state to a fresh finite cohort before clearing terminal subscriptions.
    if (busy) return true;
    busy = true;
    try {
      let pass: Preview;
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
  function apply(expected: Preview, view: MissionSnapshot, isCurrent: () => boolean, ...args: Operation) {
    const [kind, value] = args;
    const arity = kind === 'choose' || kind === 'go' || kind === 'revisit' ? 2 : 1;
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
    const { current: id, choices, marked, review } = current;
    // Review is read-only until a deliberate edit or revisit, including for Reset.
    if (review !== (kind === 'edit' || kind === 'revisit')) return false;
    const index = cards.findIndex(item => item.id === id);
    switch (kind) {
      case 'choose': {
        const option = cards[index].options.find(item => item.id === value);
        return !!option && option.id !== choices[id] &&
          publish({ ...current, choices: Object.freeze({ ...choices, [id]: option.id }) });
      }
      case 'clear': {
        if (!choices[id]) return false;
        const next = { ...choices };
        delete next[id];
        return publish({ ...current, choices: Object.freeze(next) });
      }
      case 'mark': {
        const next = { ...marked };
        if (next[id]) delete next[id];
        else next[id] = true;
        return publish({ ...current, marked: Object.freeze(next) });
      }
      case 'go':
      case 'revisit': {
        const target = cards.find(item => item.id === value);
        return !!target && (review || target.id !== id) &&
          publish({ ...current, current: target.id, review: false });
      }
      case 'next':
      case 'previous': {
        const target = cards[index + (kind === 'next' ? 1 : -1)];
        return !!target && publish({ ...current, current: target.id });
      }
      case 'review': return publish({ ...current, review: true });
      case 'edit': return publish({ ...current, review: false });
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

export type ChallengeSession = ReturnType<typeof createChallenge>;
