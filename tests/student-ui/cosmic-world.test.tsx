import React from 'react';
import client from 'react-dom/client';
import { mock, test } from 'node:test';
import assert from 'node:assert/strict';
import { renderToStaticMarkup } from 'react-dom/server';
import type { CosmicWorld, Operation } from '../../src/student/missions/world/cosmicWorldState';
import { CosmicMissionHost } from '../../src/student/missions/world/CosmicMissionHost';
import { copy, destinations } from '../../src/student/missions/world/cosmicWorldContent';
import { missionHandlers } from '../../src/student/missions/MissionShell';
import { observatoryPresentation } from '../../src/student/missions/observatory/NightSkyObservatory';
import { lightPresentation } from '../../src/student/missions/light/LightLaboratory';
import { solarPresentation } from '../../src/student/missions/solar/SolarSystemBuilder';
import { planetPresentation } from '../../src/student/missions/planets/PlanetExploration';
import { moonPresentation } from '../../src/student/missions/moon/MoonMission';
import { asteroidPresentation } from '../../src/student/missions/asteroids/AsteroidExplorer';
import { satellitePresentation } from '../../src/student/missions/satellite/SatelliteStation';
import { classificationPresentation } from '../../src/student/missions/classification/CosmicClassification';
import { challengeControls, challengePresentation } from '../../src/student/missions/challenge/FinalChallenge';

// Substitute only the renderer at module load. Never supply a return operation.
type Host = React.ReactElement<React.ComponentProps<typeof CosmicMissionHost>>;
const rendered = new WeakMap<object,Host>();
const owners = new WeakMap<object, symbol>();
function createControlledRoot(node: object) {
  assert.equal(owners.has(node),false,'competing live roots on one container');
  const identity = Symbol();
  owners.set(node,identity);
  return {
    render(element: React.ReactElement<{children:[unknown,Host]}>) {
      assert.equal(owners.get(node),identity);
      rendered.set(node,element.props.children[1]);
    },
    unmount() {
      assert.equal(owners.get(node),identity,'obsolete or duplicate unmount');
      owners.delete(node);
      rendered.delete(node);
    },
  };
}
const renderer = mock.method(client,'createRoot',createControlledRoot);
const state =
  await import('../../src/student/missions/world/cosmicWorldState').finally(() => renderer.mock.restore());
const { createCosmicWorld, MissionOutlet } = state;
const syntheticDemo: typeof state.syntheticDemo = state.syntheticDemo;
const { CosmicAdventureWorld, worldHandlers } = await import('../../src/student/missions/world/CosmicAdventureWorld');
const mounted = new WeakMap<CosmicWorld,() => void>();

// Simulate committed bindings. No mount or browser execution.
function binding(world: CosmicWorld) {
  const props = { world, view:world.snapshot() };
  const committed: {current:typeof props | null} = {current:props};
  return { props, committed, ...worldHandlers(props,committed) };
}

// Simulate React hook registration and the DOM renderer separately. The public
// render result is inspected independently of the element delivered to React DOM.
function outlet(world: CosmicWorld, browser: boolean, node = {},
  propsForOutlet: React.ComponentProps<typeof MissionOutlet> = {world,view:world.snapshot(),title:'test-title'}) {
  let commit: React.EffectCallback | undefined;
  const refs = mock.method(React,'useRef',() => ({current:null}));
  const env = mock.method(React,'useSyncExternalStore',() => browser);
  const hook = mock.method(React,'useLayoutEffect',(effect: React.EffectCallback) => { commit = effect; });
  try {
    const result = MissionOutlet(propsForOutlet);
    assert.ok(commit);
    const props = result.props as { ref: {current: unknown}; children: React.ReactNode };
    props.ref.current = node;
    if (browser) mounted.get(world)?.();
    const setup = commit;
    let cleanup = setup();
    function unbind() {
      if (!props.ref.current) return;
      props.ref.current = null;
      if (cleanup) cleanup();
    }
    if (browser) mounted.set(world,unbind);
    function replay() {
      props.ref.current = node;
      cleanup = setup();
    }
    return { result, host:rendered.get(node), unbind, replay };
  } finally {
    hook.mock.restore();
    env.mock.restore();
    refs.mock.restore();
  }
}

function shell(world: CosmicWorld) {
  const demo = world.snapshot().active!;
  const {host,unbind} = outlet(world,true);
  assert.ok(host);
  assert.equal(host.type,CosmicMissionHost);
  assert.equal(host.props.demo,demo);
  const shared = {lang:host.props.lang,onExit:host.props.onExit};
  const props = (() => {
    switch (demo.id) {
      case 'sky': return observatoryPresentation({ ...shared, session:demo.session });
      case 'light': return lightPresentation({ ...shared, lab:demo.session });
      case 'solar': return solarPresentation({ ...shared, mission:demo.session },demo.session.snapshot());
      case 'planets': return planetPresentation({ ...shared, session:demo.session });
      case 'moon': return moonPresentation({ ...shared, session:demo.session });
      case 'asteroids': return asteroidPresentation({ ...shared, session:demo.session });
      case 'satellite': return satellitePresentation({ ...shared, session:demo.session });
      case 'classification': return classificationPresentation({ ...shared, session:demo.session });
      case 'preview': return challengePresentation({ ...shared, session:demo.session });
    }
  })();
  assert.equal(props.owner,demo.owner);
  const committed: {current:typeof props | null} = {current:props};
  return { committed, unbind,
    ...missionHandlers(props,demo.owner.snapshot(),committed) };
}

const render = (world: CosmicWorld) => renderToStaticMarkup(<CosmicAdventureWorld world={world}/>);

// Use the actual parent's element type/key and registered layout effects.
// At one React position, retain the container exactly when type and key match.
function parent(world: CosmicWorld, previous?: { type: unknown; key: React.Key | null; node: object }) {
  const effects: React.EffectCallback[] = [];
  const hook = mock.method(React,'useLayoutEffect',(effect: React.EffectCallback) => { effects.push(effect); });
  let element: React.ReactElement<React.ComponentProps<typeof MissionOutlet>> | undefined;
  function Probe() {
    element = CosmicAdventureWorld({world});
    return null;
  }
  try { renderToStaticMarkup(<Probe/>); } finally { hook.mock.restore(); }
  assert.ok(element);
  const { type, key, props } = element;
  assert.equal(type,MissionOutlet);
  const node = previous && previous.type === type && previous.key === key ? previous.node : {};
  const child = outlet(world,true,node,props);
  let cleanups = effects.map(setup => setup());
  function cleanup() {
    for (const release of cleanups) if (release) release();
    child.unbind();
  }
  function replay() {
    child.replay();
    cleanups = effects.map(setup => setup());
  }
  // Capture the actual Marathi button to check synchronous binding revocation.
  const language = findLanguageButton(props.children);
  assert.ok(language);
  return { type, key, node, cleanup, replay, language };
}

function findLanguageButton(nodes: React.ReactNode): (() => boolean) | undefined {
  for (const node of React.Children.toArray(nodes)) {
    if (!React.isValidElement<{lang?: string; onClick?: () => boolean; children?: React.ReactNode}>(node)) continue;
    if (node.type === 'button' && node.props.lang === 'mr') return node.props.onClick;
    const found = findLanguageButton(node.props.children);
    if (found) return found;
  }
}

function activeSolar() {
  const w = createCosmicWorld(syntheticDemo);
  assert.ok(binding(w).enter('solar'));
  const demo = w.snapshot().active!;
  assert.ok(demo.id === 'solar');
  const {owner,session,guidance} = demo;
  owner.act('enter',owner.snapshot());
  owner.act('loaded',owner.snapshot());
  assert.ok(session.apply({kind:'planet',value:'Mars'},session.snapshot(),owner.snapshot(),() => true));
  assert.ok(guidance.apply({kind:'show',id:'example'},guidance.snapshot(),owner.snapshot(),() => true));
  return {w,demo,owner,session,guidance};
}

test('controlled renderer rejects a second live root, then allows reuse after unmount', () => {
  const node = {}, root = createControlledRoot(node);
  assert.throws(() => createControlledRoot(node),/competing live roots/);
  root.unmount();
  createControlledRoot(node).unmount();
});

test('active worlds replacing one another at the same position isolate live containers', async () => {
  const a = activeSolar(), b = activeSolar();
  const first = parent(a.w);
  const old = owners.get(first.node);
  assert.ok(old);
  first.cleanup();
  first.replay();
  assert.equal(owners.get(first.node),old);
  first.cleanup();
  const second = parent(b.w,first);
  const next = owners.get(second.node);
  assert.equal(owners.get(first.node),old);
  assert.ok(next && old !== next);
  assert.notEqual(second.node,first.node);
  assert.equal(first.language(),false);
  const current = b.w.snapshot();
  await Promise.resolve();
  assert.equal(owners.has(first.node),false);
  assert.equal(a.w.snapshot().mode,'closed');
  assert.equal(a.owner.snapshot().phase,'disposed');
  assert.equal(a.guidance.available(),false);
  assert.equal(b.w.snapshot(),current);
  assert.equal(owners.get(second.node),next);
  assert.equal(rendered.get(second.node)?.props.demo,b.demo);
  assert.ok(b.session.apply({kind:'position',value:1},b.session.snapshot(),b.owner.snapshot(),() => true));
  assert.ok(second.language());
  second.cleanup();
  const translated = parent(b.w,second);
  assert.equal(translated.node,second.node);
  await Promise.resolve();
  assert.equal(owners.get(translated.node),next);
  assert.equal(rendered.get(second.node)?.props.lang,'mr');
  assert.equal(b.w.snapshot().active,b.demo);
  assert.equal(b.session.snapshot().position,1);
  translated.cleanup();
  await Promise.resolve();
  assert.equal(owners.has(second.node),false);
});

test('same parent and outlet effect replay preserves the exact active Solar session until final cleanup', async () => {
  const {w,demo,owner,session,guidance} = activeSolar();
  const view = w.snapshot(), life = owner.snapshot(), draft = session.snapshot(), prompt = guidance.snapshot();
  const mountedParent = parent(w);
  const root = owners.get(mountedParent.node);
  assert.ok(root);
  const host = rendered.get(mountedParent.node)!;
  mountedParent.cleanup();
  assert.equal(mountedParent.language(),false);
  assert.equal(w.snapshot(),view);
  mountedParent.replay();
  await Promise.resolve();
  assert.equal(w.snapshot(),view);
  assert.equal(owner.snapshot(),life);
  assert.equal(owners.get(mountedParent.node),root);
  const fresh = rendered.get(mountedParent.node)!;
  assert.notEqual(fresh.props.onExit,host.props.onExit);
  assert.equal(fresh.props.demo,demo);
  assert.equal(session.snapshot(),draft);
  assert.equal(guidance.snapshot(),prompt);
  assert.ok(guidance.available());
  assert.ok(session.apply({kind:'position',value:2},draft,life,() => true));
  mountedParent.cleanup();
  await Promise.resolve();
  assert.equal(w.snapshot().mode,'closed');
  assert.equal(w.snapshot().active,null);
  assert.equal(owner.snapshot().phase,'disposed');
  assert.equal(guidance.available(),false);
  assert.equal(session.snapshot().planet,null);
  assert.equal(owners.has(mountedParent.node),false);
});

test('explicit revocation or disposal wins synchronously over pending parent and outlet cleanup', async () => {
  for (const end of ['revoke','dispose'] as const) {
    const {w,owner,guidance} = activeSolar();
    const p = parent(w);
    p.cleanup();
    w[end]();
    const terminal = w.snapshot();
    assert.equal(terminal.mode,end === 'revoke' ? 'unavailable' : 'closed');
    assert.equal(owner.snapshot().phase,'disposed');
    assert.equal(guidance.available(),false);
    p.replay();
    await Promise.resolve();
    assert.equal(w.snapshot(),terminal);
    assert.equal(owners.has(p.node),false);
    p.cleanup();
    await Promise.resolve();
    assert.equal(w.snapshot(),terminal);
  }
});

test('two accessible maps, translated descriptions and explicit unavailable state', () => {
  const a = createCosmicWorld(syntheticDemo), b = createCosmicWorld(syntheticDemo,'mr');
  const html = renderToStaticMarkup(<><CosmicAdventureWorld world={a}/><CosmicAdventureWorld world={b}/></>);
  const ids = [...html.matchAll(/ id="([^"]+)"/g)].map(m => m[1]);
  assert.equal(new Set(ids).size,4);
  for (const id of ids) assert.ok(html.includes('aria-labelledby="'+id+'"'));
  for (const w of [a,b]) {
    const map = render(w), {lang} = w.snapshot();
    assert.equal(map.match(/data-stop=/g)?.length,9);
    assert.equal(map.match(/aria-hidden="true" focusable="false"/g)?.length,9);
    assert.ok(map.includes(copy.notice[lang]));
    let last = 0;
    for (const item of destinations) {
      const start = map.indexOf('data-stop="'+item.id+'"');
      assert.ok(start>last);
      const button = map.slice(start,map.indexOf('</button>',start));
      assert.ok(button.includes(item.title[lang]) && button.includes(item.description[lang]) && button.includes(copy.open[lang]));
      last = start;
    }
    assert.equal(w.snapshot().active,null);
    w.revoke();
    assert.ok(render(w).includes(copy.unavailable[lang]));
    assert.doesNotMatch(render(w),/data-stop|mission-shell/);
  }
});

test('all nine real missions render ready, active and translated, pause, resume and delegate Exit', () => {
  const world = createCosmicWorld(syntheticDemo);
  const identities = new Set<symbol>();
  for (const item of destinations) {
    const map = binding(world);
    assert.ok(map.enter(item.id));
    assert.equal(map.enter(item.id),false);
    const demo = world.snapshot().active!;
    assert.equal(demo.id,item.id);
    assert.equal(demo.session.owner,demo.owner);
    const {owner} = demo;
    identities.add(owner.snapshot().identity);
    assert.equal(owner.snapshot().phase,'ready');
    const ready = render(world);
    assert.ok(ready.includes(item.title.en) && ready.includes('>Start</button>'),item.id);
    assert.doesNotMatch(ready,/data-stop=/);
    shell(world).perform('enter');
    assert.equal(owner.snapshot().phase,'active');
    const english = render(world);
    assert.ok(english.includes('>Pause</button>') && english.includes(copy.back.en));
    if (item.id === 'preview') assert.match(english,/choices are not graded or saved/);
    const draft = demo.session.snapshot();
    assert.ok(binding(world).language('mr'));
    const translated = render(world);
    assert.ok(translated.includes(item.title.mr) && translated.includes('>थांबा</button>'),item.id);
    assert.ok(translated.includes(copy.back.mr) && translated.includes(copy.notice.mr));
    assert.equal(demo.session.snapshot(),draft);
    shell(world).perform('pause');
    assert.equal(owner.snapshot().phase,'paused');
    shell(world).perform('resume');
    assert.equal(owner.snapshot().phase,'active');
    const end = shell(world);
    end.exit();
    assert.equal(owner.snapshot().phase,'disposed');
    assert.equal(world.snapshot().mode,'map');
    assert.equal(world.snapshot().focus,item.id);
    assert.equal(map.enter(item.id),false);
    assert.ok(binding(world).language('en'));
    assert.ok(binding(world).enter(item.id));
    const fresh = world.snapshot().active!;
    assert.notEqual(fresh.owner,owner);
    assert.notEqual(fresh.session,demo.session);
    end.exit();
    assert.equal(world.snapshot().active,fresh);
    shell(world).exit();
  }
  assert.equal(identities.size,9);
  world.dispose();
});

test('unmount, replacement and stale departure cannot affect a later world or mission', () => {
  const a = createCosmicWorld(syntheticDemo), b = createCosmicWorld(syntheticDemo);
  const old = binding(a);
  old.committed.current = null;
  assert.equal(old.enter('light'),false);
  old.committed.current = binding(b).props;
  assert.equal(old.enter('sky'),false);
  binding(a).enter('light');
  const previous = shell(a);
  assert.ok(!('onExit' in binding(a)));
  shell(a).exit();
  binding(a).enter('preview');
  previous.exit();
  assert.equal(a.snapshot().active?.id,'preview');
  assert.equal(b.snapshot().active,null);
  a.dispose();
});

test('public host results cannot turn direct disposal or interrupted Exit into a return', async () => {
  for (const interrupt of [false,true]) {
    const w = createCosmicWorld(syntheticDemo);
    binding(w).enter('moon');
    const view = w.snapshot();
    const server = outlet(w,false);
    assert.equal(server.host,undefined);
    const child = React.Children.toArray(server.result.props.children)[0];
    assert.ok(React.isValidElement<React.ComponentProps<typeof CosmicMissionHost>>(child));
    assert.equal(child.type,CosmicMissionHost);
    const retained = child.props.onExit;
    const live = outlet(w,true);
    assert.deepEqual(Reflect.ownKeys(live.result.props).sort(),['aria-labelledby','className','lang','ref']);
    assert.equal(live.result.props.children,undefined);
    assert.notEqual(retained,live.host!.props.onExit);
    const action = shell(w);
    const supplied = () => {};
    const adapter = CosmicMissionHost({demo:view.active!,lang:view.lang,onExit:supplied});
    assert.equal(adapter.props.onExit,supplied);
    if (interrupt) {
      view.active!.owner.subscribe(() => { action.committed.current = null; });
      action.exit();
    } else view.active!.owner.dispose();
    assert.equal(view.active!.owner.snapshot().phase,'disposed');
    retained();
    live.host!.props.onExit(); // previous, already unbound render
    adapter.props.onExit();
    action.exit();
    assert.equal(w.apply(view,() => true,...['depart'] as unknown as Operation),false);
    assert.equal(w.snapshot(),view);
    await Promise.resolve();
    assert.equal(w.snapshot().mode,'unavailable');
    assert.equal(w.snapshot().active,null);
    live.unbind();
  }
});

test('translation retires old render authority without unmounting the current renderer', async () => {
  const w = createCosmicWorld(syntheticDemo), node = {};
  binding(w).enter('moon');
  const old = outlet(w,true,node);
  const demo = w.snapshot().active!;
  assert.ok(binding(w).language('mr'));
  const fresh = outlet(w,true,node);
  await Promise.resolve();
  assert.equal(rendered.get(node),fresh.host);
  assert.equal(fresh.host!.props.demo,demo);
  assert.equal(fresh.host!.props.lang,'mr');
  demo.owner.dispose();
  old.host!.props.onExit();
  assert.equal(w.snapshot().mode,'mission');
  fresh.unbind();
  await Promise.resolve();
  assert.equal(rendered.has(node),false);
  assert.equal(w.snapshot().mode,'unavailable');
});

test('interrupted Exit retires an orphan without bypassing the shell or touching fresh entries', async () => {
  const w = createCosmicWorld(syntheticDemo);
  binding(w).enter('moon');
  const interrupted = shell(w);
  const live = w.snapshot();
  live.active!.owner.subscribe(() => { interrupted.committed.current = null; });
  interrupted.exit();
  assert.equal(live.active!.owner.snapshot().phase,'disposed');
  assert.equal(w.apply(live,() => true,...['depart'] as unknown as Operation),false);
  assert.equal(w.snapshot(),live);
  await Promise.resolve();
  assert.equal(w.snapshot().mode,'unavailable');
  assert.equal(w.snapshot().active,null);
});

test('exactly one return and queued cleanup isolation for same and different destinations', async () => {
  for (const id of ['moon','preview'] as const) {
    const fresh = createCosmicWorld(syntheticDemo);
    binding(fresh).enter('moon');
    let returns = 0;
    fresh.subscribe(() => { if (fresh.snapshot().mode === 'map') returns++; });
    const original = shell(fresh);
    original.exit();
    const map = fresh.snapshot();
    assert.equal(map.mode,'map');
    original.exit();
    assert.equal(fresh.snapshot(),map);
    assert.ok(binding(fresh).enter(id));
    const current = fresh.snapshot();
    original.exit();
    assert.equal(returns,1);
    await Promise.resolve();
    assert.equal(fresh.snapshot(),current);
    assert.equal(fresh.snapshot().active,current.active);
    assert.equal(current.active!.id,id);
    shell(fresh).perform('enter');
    assert.equal(current.active!.owner.snapshot().phase,'active');
    fresh.dispose();
  }
});

test('world host unbinding or a superseded view suppresses return even with a live shell binding', async () => {
  for (const reason of ['unbind','translate']) {
    const w = createCosmicWorld(syntheticDemo);
    binding(w).enter('moon');
    const old = shell(w);
    if (reason === 'unbind') old.unbind();
    else assert.ok(binding(w).language('mr'));
    old.exit();
    assert.equal(w.snapshot().mode,'mission');
    await Promise.resolve();
    assert.equal(w.snapshot().mode,'unavailable');
    assert.equal(w.snapshot().active,null);
  }
});

test('terminal revocation and disposal win during authorized Exit', async () => {
  for (const end of ['revoke','dispose'] as const) {
    const w = createCosmicWorld(syntheticDemo);
    binding(w).enter('preview');
    const exit = shell(w).exit;
    const seen: string[] = [];
    w.subscribe(() => seen.push(w.snapshot().mode));
    w.snapshot().active!.owner.subscribe(w[end]);
    exit();
    await Promise.resolve();
    assert.deepEqual(seen,[end === 'revoke' ? 'unavailable' : 'closed']);
    assert.equal(w.snapshot().active,null);
  }
});

test('Final Challenge shell Exit clears review and temporary records before fresh re-entry', async () => {
  const w = createCosmicWorld(syntheticDemo);
  binding(w).enter('preview');
  const demo = w.snapshot().active!;
  assert.ok(demo.id === 'preview');
  const {session} = demo;
  const first = session.snapshot();
  shell(w).perform('enter');
  const controls = () => challengeControls(session,() => true,session.snapshot());
  assert.ok(controls()('choose','preview-sky-0'));
  assert.ok(controls()('mark'));
  assert.ok(controls()('review'));
  const review = session.snapshot();
  assert.ok(binding(w).language('mr'));
  assert.equal(session.snapshot(),review);
  const stale = controls();
  shell(w).exit();
  assert.equal(w.snapshot().mode,'map');
  assert.deepEqual(session.snapshot(),first);
  assert.equal(stale('edit'),false);
  assert.ok(binding(w).enter('preview'));
  const next = w.snapshot().active!;
  assert.ok(next.id === 'preview');
  assert.notEqual(next.session,session);
  assert.deepEqual(next.session.snapshot(),first);
  await Promise.resolve();
  assert.equal(w.snapshot().active,next);
  w.dispose();
});

test('replacement during lifecycle notification suppresses obsolete pending and exit delegates', () => {
  for (const phase of ['loading','completing','disposed']) {
    const w = createCosmicWorld(syntheticDemo), other = createCosmicWorld(syntheticDemo);
    binding(w).enter('preview');
    binding(other).enter('sky');
    if (phase !== 'loading') shell(w).perform('enter');
    const action = shell(w), owner = w.snapshot().active!.owner;
    owner.subscribe(() => {
      if (owner.snapshot().phase === phase) {
        action.committed.current = shell(other).committed.current;
        w.dispose();
      }
    });
    if (phase === 'disposed') action.exit();
    else action.perform(phase === 'loading' ? 'enter' : 'complete');
    assert.equal(w.snapshot().mode,'closed');
    assert.equal(owner.snapshot().phase,'disposed');
    assert.equal(other.snapshot().active!.owner.snapshot().phase,'ready');
    other.dispose();
  }
});
