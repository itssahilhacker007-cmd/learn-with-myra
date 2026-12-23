import React from 'react';
import ReactDOM, { type Root } from 'react-dom/client';
import { CosmicMissionHost } from './CosmicMissionHost';
import { destination, type Destination, type Language } from './cosmicWorldContent';
import { openDemo, type Demo } from './cosmicWorldSession';

// This local token only selects the isolated demonstration. Revocation is permanent.
export const syntheticDemo = Symbol('Cosmic Adventure preview');
export type WorldView = Readonly<{
  mode: 'map' | 'mission' | 'unavailable' | 'closed';
  active: Demo | null;
  lang: Language;
  focus: Destination | null;
}>;
export type Operation = ['enter', Destination] | ['language', Language];

function createState(fixture?: typeof syntheticDemo, language: Language = 'en') {
  const valid = fixture === syntheticDemo && (language === 'en' || language === 'mr');
  let current: WorldView = Object.freeze({
    mode: valid ? 'map' : 'unavailable', active: null, focus: null, lang: language === 'mr' ? 'mr' : 'en',
  });
  let detach: (() => void) | undefined;
  let busy = false;
  let notifying = false;
  const observers = new Set<{ notify: () => void }>();

  function notify() {
    if (notifying) return;
    notifying = true;
    try {
      let pass: WorldView;
      do {
        pass = current;
        for (const entry of [...observers]) {
          if (pass !== current) break;
          if (!observers.has(entry)) continue;
          try { entry.notify(); } catch { /* Isolate listeners during teardown. */ }
        }
      } while (pass !== current);
    } finally {
      notifying = false;
      if (current.mode === 'closed') observers.clear();
    }
  }

  // Replace authority before cleanup. A nested terminal interruption always wins.
  function leave(mode: 'map' | 'closed' | 'unavailable') {
    if (current.mode === 'closed' || current.mode === mode) return;
    const { active, lang } = current;
    const next: WorldView = Object.freeze({
      mode, lang, active: null, focus: mode === 'map' && active ? active.id : null,
    });
    current = next;
    const unsubscribe = detach;
    detach = undefined;
    const outer = busy;
    busy = true;
    try {
      unsubscribe?.();
      active?.release();
    } finally {
      busy = outer;
    }
    if (current === next) notify();
  }

  function returned(view: WorldView, demo: Demo) {
    if (busy || notifying || current !== view || current.active !== demo ||
      demo.owner.snapshot().phase !== 'disposed') return;
    leave('map');
  }

  function apply(expected: WorldView, bound: () => boolean, ...args: Operation) {
    const [kind,value] = args;
    if (expected !== current || busy || notifying || typeof bound !== 'function' ||
      current.mode === 'closed' || args.length !== 2 || (kind !== 'enter' && kind !== 'language')) return false;
    busy = true;
    try {
      if (bound() !== true || current !== expected) return false;
      if (kind === 'language') {
        if ((value !== 'mr' && value !== 'en') || value === current.lang ||
          current.active?.owner.snapshot().phase === 'disposed') return false;
        current = Object.freeze({ ...current, lang: value });
      } else if (kind === 'enter') {
        const item = destination(value);
        if (!item || current.mode !== 'map' || current.active) return false;
        let demo: Demo | undefined;
        try {
          demo = openDemo(item.id);
          const owner = demo.owner;
          detach = owner.subscribe(() => {
            if (current.active?.owner !== owner) return;
            const phase = owner.snapshot().phase;
            if (phase === 'unavailable') leave('unavailable');
            if (phase === 'disposed') {
              // Shell delegates valid Exit synchronously after disposal. If its binding
              // was revoked, retire the orphan without inventing an authorized return.
              queueMicrotask(() => {
                if (current.active?.owner === owner) leave('unavailable');
              });
            }
          });
        } catch {
          demo?.release();
          leave('unavailable');
          return false;
        }
        current = Object.freeze({ ...current, mode: 'mission', active: demo, focus: null });
      } else return false;
      const published = current;
      notify();
      return current === published;
    } catch {
      return false;
    } finally {
      busy = false;
    }
  }

  return Object.freeze({
    snapshot: () => current, apply, returned,
    revoke: () => leave('unavailable'), dispose: () => leave('closed'),
    subscribe(notify: () => void) {
      const entry = { notify };
      if (current.mode !== 'closed') observers.add(entry);
      return () => { observers.delete(entry); };
    },
  });
}

// React reconciliation identity only. The counter retains no controller references.
let nextPresentation = 0;

// The public controller never returns an element, renderer or exit callback.
// Only this class can read the per-instance continuation.
class Controller {
  readonly #key = ++nextPresentation;
  #presentation?: object;
  #returned: ReturnType<typeof createState>['returned'];
  readonly snapshot;
  readonly apply;
  readonly revoke;
  readonly dispose;
  readonly subscribe;

  constructor(fixture?: typeof syntheticDemo, language?: Language) {
    const state = createState(fixture,language);
    this.#returned = state.returned;
    this.snapshot = state.snapshot;
    this.apply = state.apply;
    this.revoke = state.revoke;
    this.dispose = state.dispose;
    this.subscribe = state.subscribe;
    Object.freeze(this);
  }

  static usePresentation(world: Controller) {
    React.useLayoutEffect(() => {
      const generation = {};
      world.#presentation = generation;
      return () => {
        const retiring = world.snapshot().active;
        // A replay or immediate remount claims a fresh generation before this runs.
        queueMicrotask(() => {
          if (world.#presentation !== generation) return;
          world.#presentation = undefined;
          if (retiring && world.snapshot().active === retiring) world.dispose();
        });
      };
    }, [world]);
    return world.#key;
  }

  #slot?: { node: HTMLElement; root: Root; active: boolean; reclaimed: boolean };

  #mount(node: HTMLElement, view: WorldView, header: React.ReactNode) {
    const demo = view.active;
    if (this.snapshot() !== view || !demo || demo.owner.snapshot().phase === 'disposed') return;
    // React DOM alone receives the live subtree. Keep its renderer off public
    // elements, refs and controller operations, including across translations.
    const previous = this.#slot;
    if (previous?.active) return;
    const reuse = previous?.node === node;
    if (reuse) previous.reclaimed = true;
    const root = reuse ? previous.root : createRoot(node);
    const slot = { node, root, active: true, reclaimed: false };
    this.#slot = slot;
    const onExit = () => {
      if (this.#slot !== slot || !slot.active) return;
      slot.active = false;
      this.#returned(view,demo);
    };
    root.render(React.createElement(React.Fragment, null, header,
      React.createElement(CosmicMissionHost, {demo,lang:view.lang,onExit})));
    return () => {
      slot.active = false;
      // Revoke immediately. Unmount outside React's commit unless a translation
      // or Strict Mode effect replay has already reclaimed this renderer.
      queueMicrotask(() => {
        if (slot.reclaimed) return;
        if (this.#slot === slot) this.#slot = undefined;
        root.unmount();
      });
    };
  }

  static MissionOutlet({ world, view, title, children }: {
    world: Controller; view: WorldView; title: string; children?: React.ReactNode;
  }) {
    const target = React.useRef<HTMLElement>(null);
    const client = React.useSyncExternalStore(noSubscription,clientRender,serverRender);
    React.useLayoutEffect(() => {
      if (client && target.current) return world.#mount(target.current,view,children);
    }, [client,world,view,children]);
    const section = {ref:target,className:'cosmic-world',lang:view.lang,'aria-labelledby':title};
    if (client) return React.createElement('section',section);
    // Static output can describe a mission but cannot delegate a live Exit.
    return React.createElement('section',section,children,view.active &&
      React.createElement(CosmicMissionHost,{demo:view.active,lang:view.lang,onExit:inert}));
  }
}

const createRoot = ReactDOM.createRoot;
const inert = () => {};
const noSubscription = () => inert;
const clientRender = () => true;
const serverRender = () => false;
export const MissionOutlet = Controller.MissionOutlet;
export const useWorldPresentation = Controller.usePresentation;
export type CosmicWorld = Controller;
export function createCosmicWorld(fixture?: typeof syntheticDemo, language?: Language) {
  return new Controller(fixture,language);
}
