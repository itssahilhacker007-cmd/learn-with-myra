import React from 'react';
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

export function createCosmicWorld(fixture?: typeof syntheticDemo, language: Language = 'en') {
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

  // Stable component per world. Only the committed host passes this private
  // continuation down to MissionShell. No snapshot or public operation carries it.
  function Mission({ view }: { view: WorldView }) {
    let committed = false;
    React.useLayoutEffect(() => {
      committed = true;
      return () => { committed = false; };
    });
    if (view !== current || !current.active) return null;
    const demo = current.active;
    function onExit() {
      if (!committed || busy || notifying || current !== view || current.active !== demo ||
        demo.owner.snapshot().phase !== 'disposed') return;
      committed = false;
      leave('map');
    }
    return React.createElement(CosmicMissionHost, { demo, lang: view.lang, onExit });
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
    snapshot: () => current, apply, Mission,
    revoke: () => leave('unavailable'), dispose: () => leave('closed'),
    subscribe(notify: () => void) {
      const entry = { notify };
      if (current.mode !== 'closed') observers.add(entry);
      return () => { observers.delete(entry); };
    },
  });
}

export type CosmicWorld = ReturnType<typeof createCosmicWorld>;
