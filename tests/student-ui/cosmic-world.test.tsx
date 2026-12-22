import React from 'react';
import { mock, test } from 'node:test';
import assert from 'node:assert/strict';
import { renderToStaticMarkup } from 'react-dom/server';
import { CosmicAdventureWorld, worldHandlers } from '../../src/student/missions/world/CosmicAdventureWorld';
import { createCosmicWorld, syntheticDemo, type CosmicWorld, type Operation } from '../../src/student/missions/world/cosmicWorldState';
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

// Simulate committed bindings. No mount or browser execution.
function binding(world: CosmicWorld) {
  const props = { world, view:world.snapshot() };
  const committed: {current:typeof props | null} = {current:props};
  return { props, committed, ...worldHandlers(props,committed) };
}

function shell(world: CosmicWorld) {
  const demo = world.snapshot().active!;
  // Capture the production layout effect and simulate its commit. Only the
  // actual missionHandlers.exit below invokes the host's continuation.
  let commit: React.EffectCallback | undefined;
  const hook = mock.method(React,'useLayoutEffect',(effect: React.EffectCallback) => { commit = effect; });
  const host = (() => {
    try { return world.Mission({view:world.snapshot()}); }
    finally { hook.mock.restore(); }
  })();
  assert.ok(host && commit);
  assert.equal(host.props.demo,demo);
  const cleanup = commit();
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
  return { committed, unbind: () => { if (cleanup) cleanup(); },
    ...missionHandlers(props,demo.owner.snapshot(),committed) };
}

const render = (world: CosmicWorld) => renderToStaticMarkup(<CosmicAdventureWorld world={world}/>);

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
  assert.ok(binding(fresh).enter('moon'));
  const current = fresh.snapshot();
  original.exit();
  assert.equal(returns,1);
  await Promise.resolve();
  assert.equal(fresh.snapshot(),current);
  fresh.dispose();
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
