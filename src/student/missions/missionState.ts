export type MissionPhase = 'unavailable' | 'ready' | 'loading' | 'active' | 'paused'
  | 'completing' | 'completed' | 'disposed';
export type MissionSnapshot = Readonly<{ identity: symbol; phase: MissionPhase }>;

// Ordinary transitions. Only the host resolves a pending presentation operation.
// Invalidation revokes any live state. Disposal is terminal, including after revocation.
const transitions = {
  enter: ['ready', 'loading'],
  loaded: ['loading', 'active'],
  pause: ['active', 'paused'],
  resume: ['paused', 'active'],
  complete: ['active', 'completing'],
  completed: ['completing', 'completed'],
} as const;
export type MissionAction = keyof typeof transitions;

// The host must invalidate on access/protection loss and dispose before replacement.
// A fresh owner is required to re-enter after either boundary.
export function createMissionOwner(eligible: boolean) {
  const identity = Symbol('mission');
  const make = (phase: MissionPhase): MissionSnapshot => Object.freeze({ identity, phase });
  let current = make(eligible === true ? 'ready' : 'unavailable');
  const subscriptions = new Set<{ notify: () => void }>();
  let notifying = false;

  function publish(phase: MissionPhase) {
    current = make(phase);
    if (notifying) return;
    notifying = true;
    try {
      // During notification only revocation and disposal may supersede a snapshot.
      // Restart with the latest state, skipping removed subscribers and stale passes.
      let pass: MissionSnapshot;
      do {
        pass = current;
        for (const entry of [...subscriptions]) {
          if (pass !== current) break;
          if (!subscriptions.has(entry)) continue;
          try { entry.notify(); } catch { /* Isolate observers from each other and cleanup. */ }
        }
      } while (pass !== current);
    } finally {
      notifying = false;
      if (current.phase === 'disposed') subscriptions.clear();
    }
  }

  return Object.freeze({
    snapshot: () => current,
    subscribe(notify: () => void) {
      const entry = { notify };
      if (current.phase !== 'disposed') subscriptions.add(entry);
      return () => { subscriptions.delete(entry); };
    },
    // Object identity is also the operation token, even when revisiting the same phase.
    act(action: MissionAction, expected: MissionSnapshot): boolean {
      if (notifying || current !== expected || !Object.hasOwn(transitions, action)) return false;
      const [from, to] = transitions[action];
      if (current.phase !== from) return false;
      publish(to);
      return current.phase === to;
    },
    invalidate() {
      if (current.phase !== 'disposed' && current.phase !== 'unavailable') publish('unavailable');
    },
    dispose() {
      if (current.phase !== 'disposed') publish('disposed');
    },
  });
}

export type MissionOwner = ReturnType<typeof createMissionOwner>;
