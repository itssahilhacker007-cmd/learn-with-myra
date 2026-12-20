import type { MissionSnapshot } from '../missionState';
import { choices, type GuidanceId } from './solarGuidanceContent';
import type { SolarMission } from './solarState';

export type GuidanceView = Readonly<{ selected: GuidanceId | null }>;
export type GuidanceAction = { kind: 'show'; id: GuidanceId } | { kind: 'close' };

function captureInventory(supplied: readonly GuidanceId[]) {
  if (!Array.isArray(supplied)) throw new TypeError('Invalid guidance inventory');
  const length = supplied.length;
  if (!Number.isSafeInteger(length) || length < 0 || length > choices.length) {
    throw new TypeError('Invalid guidance inventory');
  }
  // Ignore custom iterators. Read each own index once, before subscribing to the mission.
  const captured: GuidanceId[] = [];
  for (let i = 0; i < length; i++) {
    if (!Object.hasOwn(supplied, i)) throw new TypeError('Invalid guidance inventory');
    captured.push(supplied[i]);
  }
  if (captured.some((id, i) => !choices.includes(id) || captured.indexOf(id) !== i)) {
    throw new TypeError('Invalid guidance inventory');
  }
  return Object.freeze(captured);
}

// The host supplies a bounded selection from the synthetic inventory and owns mission disposal.
export function createSolarGuidance(mission: SolarMission, supplied: readonly GuidanceId[]) {
  const items = captureInventory(supplied);
  const { owner } = mission;
  const listeners = new Set<{ notify: () => void }>();
  let current: GuidanceView = Object.freeze({ selected: null });
  let notifying = false;
  let released = false;

  // Ordinary changes cannot reenter. A pause or terminal interruption replaces the
  // current view immediately and restarts delivery without nesting subscriber calls.
  function publish(selected: GuidanceId | null) {
    current = Object.freeze({ selected });
    if (notifying) return;
    notifying = true;
    try {
      let pass: GuidanceView;
      do {
        pass = current;
        for (const entry of [...listeners]) {
          if (pass !== current) break;
          if (!listeners.has(entry)) continue;
          try { entry.notify(); } catch { /* One failed observer must not suppress cleanup. */ }
        }
      } while (pass !== current);
    } finally {
      notifying = false;
      if (released) listeners.clear();
    }
  }

  function release() {
    if (released) return;
    released = true;
    detach();
    publish(null);
  }
  function interrupt() {
    const { phase } = owner.snapshot();
    if (phase === 'paused' && current.selected !== null) publish(null);
    if (['unavailable', 'completing', 'completed', 'disposed'].includes(phase)) release();
  }
  const detach = owner.subscribe(interrupt);
  interrupt();

  function apply(action: GuidanceAction, expected: GuidanceView, view: MissionSnapshot, bound: () => boolean) {
    if (released || notifying || !action || typeof action !== 'object' ||
      Object.getPrototypeOf(action) !== Object.prototype || !Object.hasOwn(action, 'kind')) return false;
    const { kind } = action;
    const keys = Reflect.ownKeys(action);
    let selected: GuidanceId | null;
    if (kind === 'close' && keys.length === 1) selected = null;
    else if (kind === 'show' && keys.length === 2 && Object.hasOwn(action, 'id')) {
      selected = action.id;
      if (!items.includes(selected)) return false;
    } else return false;
    if (!bound() || released || notifying || current !== expected || owner.snapshot() !== view ||
      view.phase !== 'active' || current.selected === selected) return false;
    publish(selected);
    return true;
  }

  return Object.freeze({
    mission, items, apply, release, snapshot: () => current, available: () => !released,
    subscribe(notify: () => void) {
      const entry = { notify };
      if (!released) listeners.add(entry);
      return () => { listeners.delete(entry); };
    },
  });
}

export type SolarGuidance = ReturnType<typeof createSolarGuidance>;
