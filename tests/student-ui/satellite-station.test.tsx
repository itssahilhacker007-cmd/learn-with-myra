import React from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { missionHandlers } from '../../src/student/missions/MissionShell';
import { SatelliteStation, satelliteControls, satellitePresentation } from '../../src/student/missions/satellite/SatelliteStation';
import { createSatelliteStation } from '../../src/student/missions/satellite/satelliteState';
import { guidance, labels, prompts, type Language } from '../../src/student/missions/satellite/satelliteContent';

// Exercise production callbacks with a simulated commit boundary, without mounting.
function host(lang: Language = 'en') {
  const session = createSatelliteStation(true);
  let exits = 0;
  const props = { session, lang, onExit: () => { exits++; } };
  const element = <SatelliteStation {...props}/>;
  function bind() {
    const shell = satellitePresentation(props);
    const committed: { current: typeof shell | null } = { current: shell };
    const handlers = missionHandlers(shell, session.owner.snapshot(), committed);
    return { ...handlers, committed, act: satelliteControls(session, handlers.isCurrent, session.snapshot()) };
  }
  return { session, element, bind, render: () => renderToStaticMarkup(element), exits: () => exits };
}

for (const lang of ['en', 'mr'] as const) {
  const english = lang === 'en';
  test(lang + ' entry, satellite types, gravity and model limits', () => {
    const h = host(lang);
    const ready = h.render();
    assert.ok(ready.includes('lang="' + lang + '"'));
    assert.match(ready, english ? />Start</ : />सुरू करा</);
    assert.doesNotMatch(ready, /<svg|<fieldset/);
    assert.match(ready, english ? /Moon is Earth’s natural satellite/ : /चंद्र हा पृथ्वीचा नैसर्गिक उपग्रह/);
    assert.match(ready, english ? /artificial satellite.*people make.*orbit around Earth or another body/
      : /माणसांनी बनवून पृथ्वीभोवती किंवा दुसऱ्या खगोलीय वस्तूभोवती कक्षेत.*कृत्रिम उपग्रह/);
    assert.match(ready, english ? /moves forward.*gravity pulls it inward.*curve its path around Earth/
      : /पुढे सरकतो.*गुरुत्वाकर्षण.*आतल्या दिशेने ओढते.*पृथ्वीभोवती फिरतो/);
    assert.match(ready, english ? /not to scale.*exact orbit times.*radio coverage.*live satellite operations/
      : /प्रमाणात नाही.*अचूक वेळा.*रेडिओ संदेश पोहोचण्याचे क्षेत्र.*थेट कामकाज दाखवलेले नाही/);
    h.bind().perform('enter');
    const html = h.render();
    assert.match(html, /<h2 .*<h3>.*<svg .*aria-hidden="true".*<figcaption>.*<fieldset><legend>/s);
    assert.match(html, /role="status" aria-atomic="true"/);
    for (const label of [labels.next, labels.previous, labels.reset, labels.station, labels.satellite,
      labels.jobs, labels.communication, labels.weather, labels.navigation]) assert.ok(html.includes(label[lang]));
    assert.match(html, english ? /receiving station is on the right edge.*counterclockwise/
      : /संदेश घेणारे केंद्र पृथ्वीच्या उजव्या कडेवर.*उलट दिशेने फिरतो/);
    assert.match(html, english ? /cannot promise reception.*Other satellites may still carry messages/
      : /संदेश मिळेलच असे नाही.*इतर उपग्रह संदेश पोहोचवू शकतात/);
  });

  test(lang + ' three distinct jobs and examples leave the orbit unchanged', () => {
    const h = host(lang);
    h.bind().perform('enter');
    h.bind().act('next');
    const first = h.render();
    const orbit = (html: string) => html.match(/<figure.*?<\/figure>/s)?.[0];
    assert.ok(orbit(first));
    assert.match(first, english ? /Different satellites have different jobs/ : /वेगवेगळ्या उपग्रहांची कामे वेगवेगळी/);
    assert.match(first, english ? /Communication satellites receive signals.*relay them to another.*television programme/
      : /संदेशवहन उपग्रह.*संकेत घेतात.*दुसऱ्या ठिकाणी पाठवतात.*दूरचित्रवाणीचा कार्यक्रम/);
    for (const application of ['weather', 'navigation'] as const) {
      assert.ok(h.bind().act(application));
      const html = h.render();
      assert.equal(orbit(html), orbit(first));
      assert.equal(html.match(/aria-pressed="true"/g)?.length, 1);
      assert.ok(html.split('aria-pressed="true"')[1].split('</button>')[0].includes(labels[application][lang]));
      if (application === 'weather') {
        assert.match(html, english ? /Weather satellites observe clouds.*atmosphere.*predict rain/
          : /हवामान उपग्रह ढग.*वातावरणातील इतर परिस्थितीचे निरीक्षण.*पावसाचा अंदाज/);
      } else {
        assert.match(html, english ? /Navigation satellites send signals.*receiver.*several satellites.*together to find its location.*map on a phone/
          : /दिशादर्शक उपग्रह संकेत पाठवतात.*यंत्र अनेक उपग्रहांचे संकेत एकत्र वापरून स्वतःचे स्थान शोधते.*फोनवरील नकाशा/);
      }
    }
  });

  test(lang + ' rendered satellite and station agree with all eight direct paths', () => {
    const h = host(lang);
    h.bind().perform('enter');
    const d = 84.85281;
    const points = [[120,0],[d,-d],[0,-120],[-d,-d],[-120,0],[-d,d],[0,120],[d,d]];
    for (const [i, [x,y]] of points.entries()) {
      const html = h.render();
      const scene = html.match(/<figure.*?(<svg .*?<\/svg>)/s)![1];
      const caption = html.match(/<figcaption>.*?<\/figcaption>/)![0];
      assert.ok(caption.includes(english ? 'Position ' + (i+1) + ' of 8' : 'स्थान ' + (i+1) + ' / 8'));
      assert.match(scene, /translate\(60 0\)"><circle r="5"/);
      const satellite = scene.match(/translate\(([^ ]+) ([^)]+)\)"><use/)!;
      assert.ok(Math.abs(Number(satellite[1])-x) < .00001 && Math.abs(Number(satellite[2])-y) < .00001);
      assert.doesNotMatch(scene, /Infinity|NaN/);
      if ([0,1,7].includes(i)) {
        assert.match(caption, english ? /straight line.*is clear in this model/ : /सरळ मार्ग मोकळा आहे/);
        assert.ok(scene.includes('<line x1="60" y1="0" x2="' + satellite[1] + '" y2="' + satellite[2] + '"'));
        assert.doesNotMatch(scene, /M82 -7/);
      } else {
        assert.match(caption, english ? /Earth blocks the direct path.*station.*satellite/ : /भूकेंद्र आणि उपग्रह.*पृथ्वीचा अडथळा/);
        assert.doesNotMatch(scene, /<line/);
        assert.match(scene, /M82 -7/);
      }
      assert.ok(h.bind().act('next'));
    }
    assert.equal(h.session.snapshot().position, 1);
  });

  test(lang + ' optional guidance, reflection and neutral Finish while obstructed', () => {
    const h = host(lang);
    h.bind().perform('enter');
    h.bind().act('next');
    h.bind().act('next');
    const view = h.session.owner.snapshot();
    for (const key of prompts) {
      assert.ok(!h.render().includes(guidance[key][lang]));
      assert.ok(h.bind().act(key));
      const html = h.render();
      assert.ok(html.includes(guidance[key][lang]));
      assert.ok(html.includes(labels.close[lang]));
      assert.doesNotMatch(html, /<input|<form|<script|<audio|<textarea|https?:|score|mastery|submit/i);
      assert.equal(h.session.owner.snapshot(), view);
      assert.equal(h.session.snapshot().position, 3);
      assert.ok(h.bind().act('close'));
    }
    h.bind().perform('complete');
    assert.equal(h.session.owner.snapshot().phase, 'completed');
    assert.doesNotMatch(h.render(), /<svg|<fieldset/);
  });
}

test('returning to the same application or guidance and simulated unmount revoke callbacks', () => {
  const h = host();
  h.bind().perform('enter');
  const first = h.bind();
  first.act('navigation');
  h.bind().act('communication');
  assert.equal(first.act('next'), false);
  const second = h.bind();
  second.act('guide');
  h.bind().act('close');
  assert.equal(second.act('next'), false);
  const last = h.bind();
  last.committed.current = null;
  assert.equal(last.act('weather'), false);
  last.perform('complete');
  last.exit();
  assert.equal(h.exits(), 0);
  assert.equal(h.session.owner.snapshot().phase, 'active');
  assert.equal(h.session.snapshot().application, 'communication');
});

test('old controls never revive after a cycle, reset or pause/resume', () => {
  const h = host();
  h.bind().perform('enter');
  const first = h.bind();
  for (let i = 0; i < 8; i++) h.bind().act('next');
  assert.equal(first.act('next'), false);
  const before = h.bind();
  before.act('previous');
  assert.equal(h.session.snapshot().position, 8);
  h.bind().act('weather');
  h.bind().act('reflect');
  h.bind().act('reset');
  assert.equal(before.act('next'), false);
  assert.deepEqual(h.session.snapshot(), { position: 1, application: 'communication', prompt: null });
  assert.doesNotMatch(h.render(), /What changed as the satellite/);
  assert.match(h.render(), /Communication satellites receive/);
  const active = h.bind();
  active.perform('pause');
  assert.doesNotMatch(h.render(), /<svg/);
  h.bind().perform('resume');
  assert.equal(active.act('next'), false);
  assert.ok(h.bind().act('next'));
});

test('simultaneous sessions use distinct local SVG and heading identifiers', () => {
  const a = host(), b = host('mr');
  for (const h of [a,b]) {
    h.bind().perform('enter');
    h.bind().act('next');
  }
  const html = renderToStaticMarkup(<>{a.element}{b.element}</>);
  const ids = Array.from(html.matchAll(/ id="([^"]+)"/g), match => match[1]);
  assert.equal(new Set(ids).size, 6);
  for (const id of ids) assert.ok(html.includes('#' + id) || html.includes('aria-labelledby="' + id + '"'));
  a.session.release();
  assert.ok(b.bind().act('next'));
});

test('binding replacement revokes interaction, Exit and Finish even with the same owner', () => {
  const h = host();
  h.bind().perform('enter');
  const old = h.bind();
  old.committed.current = h.bind().committed.current;
  assert.equal(old.act('next'), false);
  old.perform('complete');
  old.exit();
  assert.equal(h.session.owner.snapshot().phase, 'active');
  const current = h.bind();
  current.exit();
  current.exit();
  assert.equal(h.exits(), 1);
  assert.equal(h.session.owner.snapshot().phase, 'disposed');
});

for (const phase of ['loading', 'completing', 'disposed'] as const) {
  test('replacement during ' + phase + ' suppresses obsolete host delegation', () => {
    const h = host(), replacement = host();
    if (phase !== 'loading') h.bind().perform('enter');
    const old = h.bind();
    h.session.owner.subscribe(() => { old.committed.current = replacement.bind().committed.current; });
    if (phase === 'disposed') old.exit();
    else old.perform(phase === 'loading' ? 'enter' : 'complete');
    assert.equal(h.session.owner.snapshot().phase, phase);
    assert.equal(h.exits(), 0);
    assert.equal(replacement.session.owner.snapshot().phase, 'ready');
    assert.equal(old.act('next'), false);
    h.session.release();
  });
}
