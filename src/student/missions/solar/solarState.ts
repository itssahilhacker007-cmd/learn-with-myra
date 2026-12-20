import { createMissionOwner, type MissionSnapshot } from '../missionState';

// English alphabetical order, independent of position.
export const planets = Object.freeze(['Earth', 'Jupiter', 'Mars', 'Mercury', 'Neptune', 'Saturn', 'Uranus', 'Venus'] as const);
export type Planet = typeof planets[number];
export type Language = 'en' | 'mr';
export const marathi: Readonly<Record<Planet, string>> = Object.freeze({
  Earth: 'पृथ्वी', Jupiter: 'गुरू', Mars: 'मंगळ', Mercury: 'बुध',
  Neptune: 'वरुण', Saturn: 'शनी', Uranus: 'अरुण', Venus: 'शुक्र',
});
export const positions = Object.freeze([1, 2, 3, 4, 5, 6, 7, 8] as const);
type Position = typeof positions[number];
type Slots = readonly (Planet | null)[];
export type Arrangement = Readonly<{
  slots: Slots;
  planet: Planet | null;
  position: Position | null;
  reviewed: boolean;
  canUndo: boolean;
}>;
export type Action = { kind: 'planet'; value: Planet } | { kind: 'position'; value: Position }
  | { kind: 'place' | 'remove' | 'undo' | 'reset' | 'review' | 'edit' };

const empty: Slots = Object.freeze(positions.map(() => null));
export const historyLimit = 16;

export function full(slots: Slots) {
  return slots.length === positions.length && planets.every(planet => slots.includes(planet));
}

export function availability({ planet, position, slots, canUndo, reviewed }: Arrangement) {
  const occupied = position !== null && slots[position - 1] !== null;
  return {
    occupied,
    place: !reviewed && planet !== null && position !== null && !occupied,
    remove: !reviewed && planet !== null && slots.includes(planet),
    undo: !reviewed && canUndo,
    reset: !reviewed && (planet !== null || position !== null || slots.some(Boolean)),
    review: !reviewed && full(slots),
    edit: reviewed,
  };
}

export function createSolarMission(eligible: boolean) {
  const owner = createMissionOwner(eligible);
  const history: Slots[] = [];
  const listeners = new Set<() => void>();
  const initial = (): Arrangement => Object.freeze({
    slots: empty, planet: null, position: null, reviewed: false, canUndo: false,
  });
  let current = initial();
  let notifying = false;
  function publish(next: Arrangement) {
    current = Object.freeze(next);
    // Only the terminal listener below can nest, once, after detaching itself.
    const outer = notifying;
    notifying = true;
    try {
      for (const listener of [...listeners]) {
        if (current !== next) break;
        if (listeners.has(listener)) {
          try { listener(); } catch { /* Keep other views synchronized. */ }
        }
      }
    } finally {
      notifying = outer;
    }
  }

  const detach = owner.subscribe(() => {
    const { phase } = owner.snapshot();
    if (phase === 'disposed' || phase === 'unavailable' || phase === 'completed') {
      detach();
      history.length = 0;
      try { publish(initial()); } finally { listeners.clear(); }
    }
  });

  function apply(action: Action, draft: Arrangement, view: MissionSnapshot, isCurrent: () => boolean) {
    if (notifying || !action || typeof action !== 'object' || Object.getPrototypeOf(action) !== Object.prototype) return false;
    const { kind } = action;
    const selection = kind === 'planet' || kind === 'position';
    if (!Object.hasOwn(action, 'kind') || Object.keys(action).length !== (selection ? 2 : 1)
      || (selection && !Object.hasOwn(action, 'value'))) return false;
    const value = selection ? action.value : null;
    if (!isCurrent() || owner.snapshot() !== view || view.phase !== 'active' || current !== draft) return false;
    const { planet, position, slots, reviewed } = draft;
    const allowed = availability(draft);
    function change(next: Slots) {
      history.push(slots);
      if (history.length > historyLimit) history.shift();
      publish({ ...initial(), slots: Object.freeze(next), canUndo: true });
    }
    switch (kind) {
      case 'planet':
        if (reviewed || !planets.includes(value as Planet) || value === planet) return false;
        publish({ ...draft, planet: value as Planet });
        break;
      case 'position':
        if (reviewed || !positions.includes(value as Position) || value === position) return false;
        publish({ ...draft, position: value as Position });
        break;
      case 'place':
        if (!allowed.place) return false;
        change(positions.map(id => id === position ? planet : slots[id - 1] === planet ? null : slots[id - 1]));
        break;
      case 'remove':
        if (!allowed.remove) return false;
        change(slots.map(item => item === planet ? null : item));
        break;
      case 'undo':
        if (!allowed.undo) return false;
        publish({ ...initial(), slots: history.pop()!, canUndo: history.length > 0 });
        break;
      case 'reset':
        if (!allowed.reset) return false;
        // Only a reset that changes placements consumes an undo slot.
        if (slots.some(Boolean)) change(empty);
        else publish({ ...initial(), canUndo: draft.canUndo });
        break;
      case 'review': case 'edit':
        if (!allowed[kind]) return false;
        publish({ ...draft, reviewed: kind === 'review', planet: null, position: null });
        break;
      default: return false;
    }
    return true;
  }

  return Object.freeze({
    owner, apply, snapshot: () => current,
    subscribe(listener: () => void) {
      if (!['disposed', 'completed', 'unavailable'].includes(owner.snapshot().phase)) listeners.add(listener);
      return () => { listeners.delete(listener); };
    },
  });
}

export type SolarMission = ReturnType<typeof createSolarMission>;
