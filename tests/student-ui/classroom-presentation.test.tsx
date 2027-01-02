import React from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { ClassroomPresentation, displayCondition, displayControls } from '../../src/student/classroom/presentation/ClassroomPresentation';
import { Smartboard } from '../../src/student/classroom/presentation/Smartboard';
import { sampleLesson, pair, type Language, type Condition } from '../../src/student/classroom/presentation/presentationContent';

const render = (condition: Condition, initialLanguage: Language = 'en') =>
  renderToStaticMarkup(<ClassroomPresentation lesson={sampleLesson} condition={condition} initialLanguage={initialLanguage}/>);

test('sample is frozen through all passages and key points', () => {
  assert.ok(Object.isFrozen(sampleLesson));
  for (const value of Object.values(sampleLesson)) {
    if (typeof value !== 'object') continue;
    assert.ok(Object.isFrozen(value));
    if (Array.isArray(value)) assert.ok(value.every(item => Object.isFrozen(item)));
  }
});

test('English context, structured learning material and explicit preview status', () => {
  const html = render('ready');
  assert.match(html,/lang="en".*Ungraded preview.*Science \/ Light and shadows.*<h1 .*How does a shadow form\?/s);
  assert.match(html,/<article .*<h2 .*Smartboard.*Learning goal.*blocking light.*Explanation.*straight lines/s);
  assert.match(html,/<h3>Key points<\/h3><ul><li>.*<li>.*Remember.*opaque object/s);
  assert.match(html,/role="group" aria-label="Lesson views"/);
  assert.match(html,/aria-pressed="true">Explanation/);
  assert.match(html,/>Example.*>Another way.*>Think about it/s);
  assert.doesNotMatch(html,/Back to topic|<form|<input|<textarea|submit|correct answer|mastery/i);
});

test('Marathi chrome, content, controls and fallbacks stay translated', () => {
  const html = render('ready','mr');
  assert.match(html,/lang="mr".*नमुना धडा.*विज्ञान \/ प्रकाश आणि सावल्या.*सावली कशी तयार होते/s);
  assert.match(html,/स्क्रीनवरील भाषा.*धड्याचे भाग.*स्पष्टीकरण.*उदाहरण.*दुसऱ्या प्रकारे.*विचार करा/s);
  assert.match(html,/शिकण्याचे उद्दिष्ट.*लाकडी ठोकळा.*महत्त्वाचे मुद्दे.*लक्षात ठेवा.*ध्वनी.*मिस मायरा/s);
  assert.doesNotMatch(html.replace(/<[^>]*>/g,'').replace('English',''),/[a-z]/i);
});

test('original diagram has a written equivalent and the teacher and media need no external assets', () => {
  const html = render('ready');
  assert.match(html,/<figcaption aria-live="polite" aria-atomic="true">.*Light travels in straight lines.*<\/figcaption>/);
  assert.match(html,/<aside .*MISS\. MYRA.*Sample teacher illustration/s);
  assert.match(html,/No audio or video in this preview/);
  assert.equal(html.match(/<svg(?=[^>]*aria-hidden="true")(?=[^>]*focusable="false")/g)?.length,2);
  assert.match(html,/Play.*Previous step.*Next step.*Place the block.*Reset.*Read all three steps.*A block stops some of the light/s);
  assert.doesNotMatch(html,/<img|<video|<audio|<iframe|<source|href=|src=/);
});

test('missing illustration and optional passages hide dependent choices in both languages', () => {
  const limited = { ...sampleLesson, illustration:undefined, question:undefined, example:undefined,
    alternative:pair('Only English','') };
  for (const initialLanguage of ['en','mr'] as const) {
    const html = renderToStaticMarkup(<ClassroomPresentation lesson={limited} condition="ready" initialLanguage={initialLanguage}/>);
    assert.match(html,initialLanguage === 'en' ? /Illustration unavailable. Use the written/ : /चित्र उपलब्ध नाही. लिखित/);
    assert.doesNotMatch(html,/Only English|>Example<|>Another way<|>Think about it<|>उदाहरण<|>विचार करा<|<figure/);
    assert.match(html,/Teacher space · Illustration unavailable|शिक्षिकेसाठी जागा/);
    assert.equal(html.match(/<button [^>]*aria-pressed/g)?.length,3);
  }
});

test('example, alternate explanation and reflection present only the requested supplied panel', () => {
  for (const lang of ['en','mr'] as const) {
    for (const panel of ['example','alternative','question'] as const) {
      const html = renderToStaticMarkup(<Smartboard lesson={sampleLesson} panel={panel} lang={lang}/>);
      assert.ok(html.includes(sampleLesson[panel]![lang]));
      assert.ok(!html.includes(sampleLesson.explanation[0][lang]));
      if (panel === 'question') assert.match(html,lang === 'en' ? /No answer is collected/ : /उत्तर नोंदवले जात नाही/);
      assert.doesNotMatch(html,/<button|<form|<textarea|<input/);
    }
  }
});

test('long bilingual supplied text is preserved and markup is inert', () => {
  const passage = pair('Light travels. '.repeat(600)+'<script>test()</script>',
    'प्रकाश सरळ जातो. '.repeat(600)+'<img src=x onerror=alert(1)>');
  const lesson = {...sampleLesson,explanation:[passage]};
  for (const lang of ['en','mr'] as const) {
    const html = renderToStaticMarkup(<ClassroomPresentation lesson={lesson} condition="ready" initialLanguage={lang}/>);
    assert.ok(html.includes(passage[lang].split('<')[0]));
    assert.match(html,lang === 'en' ? /&lt;script&gt;test\(\)&lt;\/script&gt;/ : /&lt;img src=x onerror=alert\(1\)&gt;/);
    assert.doesNotMatch(html,/<script|<img/);
  }
});

test('missing or empty material and unsupported condition fail closed', () => {
  assert.equal(displayCondition({condition:'ready'}),'empty');
  assert.equal(displayCondition({condition:'ready',lesson:{...sampleLesson,explanation:[]}}),'empty');
  assert.equal(displayCondition({condition:'ready',lesson:{...sampleLesson,title:pair('Title','')}}),'empty');
  for (const status of ['assessment','activity','__proto__','uncertain','delivered',422,null]) {
    assert.equal(displayCondition({condition:status as never,lesson:sampleLesson}),'terminal');
  }
});

test('non-ready states hide previous content and provide neutral bilingual status', () => {
  const cases: [Condition,RegExp,RegExp][] = [
    ['initial',/Choose a lesson/,/धडा निवडा/],['empty',/no material/,/अजून मजकूर नाही/],
    ['loading',/Getting the board ready/,/फळा तयार होत आहे/],
    ['temporary',/temporarily unavailable/,/सध्या उपलब्ध नाही/],
    ['recoverable',/try again later/,/नंतर पुन्हा प्रयत्न/],
    ['terminal',/no longer available/,/आता उपलब्ध नाही/],
    ['clarification',/Which part needs explaining/,/कोणता भाग समजावून/],
  ];
  for (const [status,en,mr] of cases) for (const lang of ['en','mr'] as const) {
    const html = render(status,lang);
    assert.match(html,lang === 'en' ? en : mr);
    assert.match(html,/<div class="myra-board"><h2>.*<\/h2><p role=/);
    assert.equal(html.includes('<progress'),status === 'loading');
    assert.ok(html.includes('aria-busy="'+(status === 'loading')+'"'));
    assert.ok(html.includes(status === 'terminal' || status === 'recoverable' ? 'role="alert"' : 'role="status"'));
    assert.doesNotMatch(html,/<article|<figure|How does a shadow|सावली कशी|assessment|grade your|retry answer/i);
  }
});

test('simultaneous instances have unique headings, gradients and local references', () => {
  const html = renderToStaticMarkup(<>
    <ClassroomPresentation lesson={sampleLesson} condition="ready" back={() => {}}/>
    <ClassroomPresentation lesson={sampleLesson} condition="ready" initialLanguage="mr" back={() => {}}/>
  </>);
  const ids = [...html.matchAll(/ id="([^"]+)"/g)].map(m => m[1]);
  assert.equal(ids.length,8);
  assert.equal(new Set(ids).size,8);
  for (const id of ids) assert.ok(html.includes('aria-labelledby="'+id+'"') || html.includes('url(#'+id+')'));
  assert.match(html,/Back to topic.*विषयाकडे परत जा/s);
});

const sparse = Object.freeze(new Array<typeof sampleLesson.explanation[number]>(2));
const partial = Object.freeze([sampleLesson.explanation[0],, sampleLesson.explanation[1]]);
const ready = (lesson: typeof sampleLesson) => displayCondition({ condition:'ready', lesson });

test('R01 frozen sparse and empty explanations normalize to empty', () => {
  for (const explanation of [sparse, []]) assert.equal(ready({...sampleLesson, explanation}), 'empty');
});

test('R02 every explanation position requires a bilingual paragraph', () => {
  for (const explanation of [partial, [pair('Light',' ')]]) {
    assert.equal(ready({...sampleLesson, explanation}), 'empty');
  }
});

test('R03 incomplete points cannot produce a list', () => {
  for (const points of [partial, sparse, [pair('', 'प्रकाश')]]) {
    const lesson = {...sampleLesson, points};
    assert.equal(ready(lesson), 'empty');
    assert.doesNotMatch(renderToStaticMarkup(<ClassroomPresentation condition="ready" lesson={lesson}/>), /<ul|<li>/);
  }
});

test('R04 invalid material hides the board and dependent panels', () => {
  for (const lesson of [{...sampleLesson, explanation:sparse}, {...sampleLesson, points:partial}]) {
    const html = renderToStaticMarkup(<ClassroomPresentation condition="ready" lesson={lesson}/>);
    assert.match(html,/no material to display/);
    assert.doesNotMatch(html,/<article|Lesson views|How does a shadow|Think about it/);
  }
});

test('R05 invalid material cannot publish panel changes', () => {
  for (const lesson of [{...sampleLesson, explanation:partial}, {...sampleLesson, points:sparse}]) {
    const binding = { lesson, condition:'ready', lang:'en', panel:'explanation' } as const;
    const act = displayControls(binding, {current:binding}, () => assert.fail('published invalid selection'));
    for (const panel of ['example','alternative','question'] as const) assert.equal(act('view',panel),false);
  }
});

test('R06 dense bilingual material preserves language, views and optional points', () => {
  for (const lang of ['en','mr'] as const) {
    for (const points of [sampleLesson.points, [], undefined]) {
      const lesson = {...sampleLesson, points};
      assert.equal(ready(lesson),'ready');
      const html = renderToStaticMarkup(<ClassroomPresentation condition="ready" initialLanguage={lang} lesson={lesson}/>);
      for (const text of [...lesson.explanation, ...(points ?? [])]) assert.ok(html.includes(text[lang]));
      assert.equal(html.includes('<ul>'),!!points?.length);
      assert.match(html,lang === 'en' ? /Think about it/ : /विचार करा/);
    }
  }
});
