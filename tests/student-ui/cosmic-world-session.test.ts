import { test } from 'node:test';
import assert from 'node:assert/strict';
import { attachGuidance } from '../../src/student/missions/world/cosmicWorldSession';
import { createCosmicWorld, syntheticDemo } from '../../src/student/missions/world/cosmicWorldState';
import { createSolarMission, planets, positions, type Action } from '../../src/student/missions/solar/solarState';
import { solarPresentation } from '../../src/student/missions/solar/SolarSystemBuilder';
import { missionHandlers } from '../../src/student/missions/MissionShell';
import { challengeControls } from '../../src/student/missions/challenge/FinalChallenge';

test('partial Solar construction failure disposes the first owner', () => {
  const mission = createSolarMission(true);
  assert.throws(() => attachGuidance(mission,['example','example']),TypeError);
  assert.equal(mission.owner.snapshot().phase,'disposed');
});

test('Solar uses one identity, preserves arrangement and Undo, requires explicit structural review to Finish', () => {
  const world = createCosmicWorld(syntheticDemo);
  world.apply(world.snapshot(),() => true,'enter','solar');
  const demo = world.snapshot().active!;
  assert.ok(demo.id === 'solar');
  const { owner, session: mission, guidance } = demo;
  assert.equal(guidance.mission,mission);
  assert.equal(owner,mission.owner);
  const shell = () => {
    const props = solarPresentation({mission,lang:world.snapshot().lang,onExit(){}},mission.snapshot());
    return missionHandlers(props,owner.snapshot(),{current:props});
  };
  const act = (action: Action) => mission.apply(action,mission.snapshot(),owner.snapshot(),() => true);
  shell().perform('enter');
  shell().perform('complete');
  assert.equal(owner.snapshot().phase,'active');
  function place(i: number) {
    assert.ok(act({kind:'planet',value:planets[i]}));
    assert.ok(act({kind:'position',value:positions[i]}));
    assert.ok(act({kind:'place'}));
  }
  place(0);
  assert.ok(guidance.apply({kind:'show',id:'example'},guidance.snapshot(),owner.snapshot(),() => true));
  const arrangement = mission.snapshot(), guide = guidance.snapshot();
  assert.ok(world.apply(world.snapshot(),() => true,'language','mr'));
  assert.equal(world.snapshot().active,demo);
  assert.equal(mission.snapshot(),arrangement);
  assert.equal(guidance.snapshot(),guide);
  assert.ok(act({kind:'undo'}));
  assert.equal(mission.snapshot().slots[0],null);
  planets.forEach((_,i) => place(i));
  shell().perform('complete');
  assert.equal(owner.snapshot().phase,'active');
  assert.ok(act({kind:'review'}));
  const stale = shell();
  assert.ok(act({kind:'edit'}));
  stale.perform('complete');
  assert.equal(owner.snapshot().phase,'active');
  assert.ok(act({kind:'review'}));
  shell().perform('complete');
  assert.equal(owner.snapshot().phase,'completed');
  assert.equal(guidance.available(),false);
  assert.ok(mission.snapshot().slots.every(p => p === null));
  world.dispose();
});

test('Solar revocation clears guidance and arrangements independently across worlds', () => {
  const worlds = [createCosmicWorld(syntheticDemo),createCosmicWorld(syntheticDemo)];
  const demos = worlds.map(w => {
    w.apply(w.snapshot(),() => true,'enter','solar');
    const demo = w.snapshot().active!;
    assert.ok(demo.id === 'solar');
    demo.owner.act('enter',demo.owner.snapshot());
    demo.owner.act('loaded',demo.owner.snapshot());
    return demo;
  });
  const [a,b] = demos;
  assert.notEqual(a.guidance,b.guidance);
  a.session.apply({kind:'planet',value:'Mars'},a.session.snapshot(),a.owner.snapshot(),() => true);
  a.guidance.apply({kind:'show',id:'question'},a.guidance.snapshot(),a.owner.snapshot(),() => true);
  assert.equal(b.session.snapshot().planet,null);
  worlds[0].revoke();
  assert.equal(a.guidance.available(),false);
  assert.equal(a.guidance.snapshot().selected,null);
  assert.equal(a.session.snapshot().planet,null);
  assert.equal(b.guidance.available(),true);
  worlds[1].dispose();
});

test('preview choices survive translation and clear on direct disposal without granting return', async () => {
  const w = createCosmicWorld(syntheticDemo);
  w.apply(w.snapshot(),() => true,'enter','preview');
  const demo = w.snapshot().active!;
  assert.ok(demo.id === 'preview');
  const { session,owner } = demo;
  const first = session.snapshot();
  owner.act('enter',owner.snapshot());
  owner.act('loaded',owner.snapshot());
  const controls = () => challengeControls(session,() => true,session.snapshot());
  assert.ok(controls()('choose','preview-sky-0'));
  assert.ok(controls()('mark'));
  assert.ok(controls()('review'));
  const review = session.snapshot();
  assert.ok(w.apply(w.snapshot(),() => true,'language','mr'));
  assert.equal(w.snapshot().active,demo);
  assert.equal(session.snapshot(),review);
  assert.equal(controls()('clear'),false);
  const old = controls();
  const view = w.snapshot();
  owner.dispose();
  assert.equal(Reflect.apply(w.apply,w,[view,() => true,'depart']),false);
  assert.equal(w.snapshot(),view);
  assert.deepEqual(session.snapshot(),first);
  assert.equal(old('edit'),false);
  await Promise.resolve();
  assert.equal(w.snapshot().mode,'unavailable');
  assert.equal(w.snapshot().active,null);
  w.dispose();
});
