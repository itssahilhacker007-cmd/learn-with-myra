import React, { useId, useLayoutEffect, useRef, useSyncExternalStore } from 'react';
import { CosmicMissionHost } from './CosmicMissionHost';
import { CosmicWorldMap } from './CosmicWorldMap';
import { copy, type Destination, type Language } from './cosmicWorldContent';
import type { CosmicWorld, WorldView } from './cosmicWorldState';

type Binding = Readonly<{ world: CosmicWorld; view: WorldView }>;
export function worldHandlers(binding: Binding, committed: React.RefObject<Binding | null>) {
  const { world, view } = binding;
  const bound = () => committed.current === binding;
  return {
    enter: (id: Destination) => world.apply(view,bound,'enter',id),
    language: (lang: Language) => world.apply(view,bound,'language',lang),
    onExit: () => world.apply(view,bound,'depart'),
  };
}

// Supply a fresh external world per isolated host. Revoke on availability loss.
// The creator owns final disposal, including worlds never mounted.
export function CosmicAdventureWorld({ world }: { world: CosmicWorld }) {
  const view = useSyncExternalStore(world.subscribe,world.snapshot,world.snapshot);
  const { lang, active, mode, focus } = view;
  const title = useId();
  const root = useRef<HTMLElement>(null);
  const committed = useRef<Binding | null>(null);
  const binding = { world, view };
  const actions = worldHandlers(binding,committed);
  useLayoutEffect(() => {
    committed.current = binding;
    return () => { committed.current = null; };
  }, [binding]);
  useLayoutEffect(() => () => {
    if (world.snapshot().active) world.dispose();
  }, [world]);
  useLayoutEffect(() => {
    if (active) root.current?.querySelector<HTMLElement>('.cosmic-return')?.focus();
    else if (focus) root.current?.querySelector<HTMLButtonElement>('[data-stop="'+focus+'"]')?.focus();
  }, [active,focus]);
  return <section className="cosmic-world" lang={lang} ref={root} aria-labelledby={title}>
    <header className="cosmic-header">
      <h1 id={title}>{copy.title[lang]}</h1>
      {mode !== 'closed' && <div role="group" aria-label={copy.language[lang]}>
        {(['en','mr'] as const).map(code => <button type="button" key={code} lang={code}
          aria-pressed={lang === code} onClick={() => actions.language(code)}>
          {code === 'en' ? 'English' : 'मराठी'}
        </button>)}
      </div>}
    </header>
    <p className="cosmic-notice">{copy.notice[lang]}</p>
    {mode === 'map' && <CosmicWorldMap lang={lang} enter={actions.enter}/>}
    {active && <>
      <p className="cosmic-return" tabIndex={-1}>{copy.back[lang]}</p>
      <CosmicMissionHost demo={active} lang={lang} onExit={actions.onExit}/>
    </>}
    {(mode === 'closed' || mode === 'unavailable') && <p role="status">{copy[mode][lang]}</p>}
  </section>;
}
