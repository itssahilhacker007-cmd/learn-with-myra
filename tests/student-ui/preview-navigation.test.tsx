import React from 'react';
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { renderToStaticMarkup } from 'react-dom/server';
import { StudentDashboard } from '../../src/student/learning/StudentDashboard';
import { ProgressPresentation } from '../../src/student/learning/ProgressPresentation';
import { bindNavigation, destinations, landing, navigate } from '../../src/student/learning/previewNavigation';
import { createCosmicWorld, syntheticDemo } from '../../src/student/missions/world/cosmicWorldState';

test('dashboard opens with one active destination and all six links in Marathi', () => {
  const html = renderToStaticMarkup(<StudentDashboard initialLanguage="mr"/>);
  assert.match(html,/aria-current="page" data-page="home".*मुख्य पान/);
  assert.equal(html.match(/aria-current=/g)?.length,1);
  for (const page of destinations) assert.ok(html.includes('data-page="'+page+'"'));
});

test('Back restores the origin and Home clears the path from any destination', () => {
  let route = landing;
  for (const page of destinations.slice(1)) {
    const next = navigate(route,page,true)!;
    assert.equal(next.page,page);
    const back = navigate(next,'back',true)!;
    assert.equal(back.page,route.page);
    assert.equal(back.restore,page);
    assert.deepEqual(navigate(next,'home',true)?.history,[]);
    route = next;
  }
  assert.equal(navigate(landing,'back',true),undefined);
  assert.equal(navigate(route,'back',false)?.page,'cosmic');
});

test('unavailable material is skipped and progress without an owner exposes no records', () => {
  for (const target of ['revision','practice','classroom','unknown'] as const) {
    assert.equal(navigate(landing,target as never,false),undefined);
  }
  const lesson = navigate(landing,'classroom',true)!;
  const record = navigate(lesson,'progress',false)!;
  assert.equal(navigate(record,'back',false)?.page,'home');
  const html = renderToStaticMarkup(<ProgressPresentation lang="mr"/>);
  assert.match(html,/नोंदी उपलब्ध नाहीत/);
  assert.doesNotMatch(html,/<details|<progress/);
});

test('language survives replacement and obsolete or duplicate callbacks are inert', () => {
  const binding = { route:landing, ready:true, lang:'mr' as const };
  const current = { current:binding };
  const calls: string[] = [];
  const go = bindNavigation(binding,current,(next,lang) => calls.push(next.page + lang));
  assert.ok(go('classroom'));
  assert.equal(go('practice'),false);
  current.current = {...binding};
  assert.equal(go('revision'),false);
  assert.deepEqual(calls,['classroommr']);
});

test('only current world language crosses a map exit, and disposal retires callbacks', () => {
  const world = createCosmicWorld(syntheticDemo,'en');
  const binding = { route:navigate(landing,'cosmic',true)!, ready:true, lang:'en' as const };
  const current = {current:binding};
  const calls: string[] = [];
  const go = bindNavigation(binding,current,(_,lang) => calls.push(lang));
  const old = world.snapshot();
  assert.ok(world.apply(old,()=>true,'language','mr'));
  assert.equal(go('back',world,old),false);
  const map = world.snapshot();
  assert.ok(go('home',world,map));
  world.dispose();
  assert.equal(world.snapshot().mode,'closed');
  assert.equal(go('home',world,map),false);
  assert.deepEqual(calls,['mr']);
});

test('mission ownership blocks the shell even before the map controls disappear', () => {
  const world = createCosmicWorld(syntheticDemo);
  const binding = { route:navigate(landing,'cosmic',true)!, ready:true, lang:'en' as const };
  const go = bindNavigation(binding,{current:binding},()=>assert.fail('mission bypass'));
  const map = world.snapshot();
  assert.ok(world.apply(map,()=>true,'enter','light'));
  const mission = world.snapshot();
  assert.equal(go('home',world,map),false);
  assert.equal(go('back',world,mission),false);
  assert.equal(go('practice'),false);
  world.dispose();
  assert.equal(mission.active?.owner.snapshot().phase,'disposed');
});
