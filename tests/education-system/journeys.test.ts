import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { test } from 'node:test';
import { fixture, topic, hint, explanation, message, choice, responses, incomplete } from './harness';

type Client = Awaited<ReturnType<typeof fixture>>;
async function grade(f: Client, prefix: string, correct = true) {
  const q = await f.json(prefix + '/questions');
  const answer = q.answerKind === 'arrangement' ? { kind: 'arrangement', itemIds: correct ? ['look','name'] : ['name','look'] } :
    q.answerKind === 'text' ? { kind: 'text', text: 'marked side' } : choice(correct);
  const body = { questionIssueId: q.questionIssueId, questionId: q.questionId, answer, clientRequestId: randomUUID() };
  const result = await f.json(prefix + '/answers', body);
  assert.equal(result.correct, correct);
  return { q, body, result };
}

test('SYS01–03 catalog selection binds the learner, curriculum, teaching turn and progress', async t => {
  const f = await fixture(t);
  const catalog = await f.json('/catalog');
  const subject = catalog.subjects.find((s: {chapters: {chapterId: string}[]}) => s.chapters.some(c => c.chapterId === 'demo:chapter:lamp-globe'));
  const chapter = await f.json('/chapters/' + subject.chapters[0].chapterId);
  assert.equal(chapter.subjectId, subject.subjectId);
  const selected = chapter.topics.find((v: {topicId:string}) => v.topicId === topic);
  const detail = await f.json('/topics/' + selected.topicId);
  assert.equal(detail.chapterId, chapter.chapterId);
  assert.deepEqual(detail.objectives.map((v: {objectiveId:string}) => v.objectiveId), selected.objectiveIds);
  assert.ok(selected.objectiveIds.length);
  assert.deepEqual(detail.references, []);
  const session = await f.json('/sessions', { topicId: topic, requestedLanguage: 'en' }, 201);
  assert.match(session.sessionId, /^session:/);
  const row = f.db.prepare('SELECT * FROM learning_sessions WHERE session_id=?').get(session.sessionId)!;
  assert.ok(row.learner_id);
  assert.deepEqual([row.topic_id,row.requested_language,row.state,row.curriculum_package_id,row.curriculum_content_version,row.curriculum_digest],
    [topic,'en','active',f.catalog.index.packageId,f.catalog.index.contentVersion,f.catalog.index.digest]);
  await f.json('/sessions', { topicId: 'demo:topic:unpublished', requestedLanguage: 'en' }, 404);
  const before = await f.json('/progress');
  const turn = await f.json('/sessions/' + session.sessionId + '/messages', message());
  assert.deepEqual([turn.explanation,turn.explanationReview,turn.sessionId,turn.topicId,turn.responseLanguage,turn.verifiedRefs],
    [explanation,'unreviewed_ai',session.sessionId,topic,'en',[]]);
  assert.equal(f.calls.length, 1);
  assert.equal(turn.intent, "explain");
  assert.ok(JSON.parse(f.calls[0]).evidence.some((text: string) => /lamp/i.test(text)));
  assert.deepEqual(await f.json('/progress'), before);
});

test('SYS04–05 fallback, unavailable evidence and localized approved hints', async t => {
  let mode = 'malformed';
  const f = await fixture(t, { async generate() {
    if (mode === 'offline') throw Error('PRIVATE_PROVIDER_SENTINEL');
    return mode === 'malformed' ? '{' : JSON.stringify({ explanation, responseLanguage: 'mr' });
  } });
  const prefix = '/sessions/' + await f.session();
  for (mode of ['malformed','offline','mismatch']) {
    const turn = await f.json(prefix + '/messages', message());
    assert.equal(turn.explanationReview, 'system_fallback');
    assert.deepEqual(turn.verifiedRefs, []);
    assert.ok(!JSON.stringify(turn).includes('PRIVATE_PROVIDER_SENTINEL'));
  }
  await f.json(prefix + '/teaching', { ...hint, conceptId: 'demo:concept:turning-model', hintLevel: 2 }, 503);
  const missing = await f.json(prefix + '/teaching', { conceptId: 'demo:concept:turning-model', intent: 'explain' });
  assert.equal(missing.state, 'content_unavailable');
  assert.equal(missing.explanationReview, 'system_fallback');
  assert.deepEqual(missing.verifiedRefs, []);
  assert.equal(f.calls.length, 3);
  for (const [requested,actual,wording] of [['en','en','Look at which marked side faces the fixed lamp.'],
    ['mr','mr','स्थिर दिव्याकडे कोणती खूण आहे ते पाहा.'],['mixed','en','Look at which marked side faces the fixed lamp.']]) {
    const turn = await f.json('/sessions/' + await f.session(requested) + '/teaching', hint);
    assert.deepEqual([turn.requestedLanguage,turn.responseLanguage,turn.languageFallback,turn.hint.level,turn.hint.text,turn.explanationReview],
      [requested,actual,requested !== actual,1,wording,'system_fallback']);
  }
});

test('SYS06–10,24 assessment, retry, uncertainty and distinct-question mastery across sessions', async t => {
  const f = await fixture(t);
  const id = await f.session();
  const p = '/sessions/' + id;
  await f.json(p + '/messages', message());
  const attempts = () => f.db.prepare('SELECT count(*) AS n FROM assessment_attempts').get()!.n;
  const wrong = await grade(f,p,false);
  assert.equal(wrong.result.feedback, 'Check which side faces the lamp in this model.');
  assert.deepEqual(await f.json(p + '/answers', wrong.body), wrong.result);
  await f.json(p + '/answers', { ...wrong.body, answer: choice() }, 409);
  assert.equal(attempts(),1);
  await grade(f,p,false);
  await grade(f,p);
  await grade(f,p);
  const text = await f.json(p + '/questions');
  assert.equal(text.answerKind,'text');
  const before = await f.json('/progress');
  await f.json(p + '/answers', { questionIssueId:text.questionIssueId,questionId:text.questionId,clientRequestId:randomUUID(),
    answer:{kind:'text',text:'unrelated fictional wording'} },422);
  assert.deepEqual(await f.json(p + '/questions'),text);
  assert.deepEqual(await f.json('/progress'),before);
  assert.equal(attempts(),4);
  await grade(f,p);
  // Separate sessions allow repeated first questions while preserving the learner-wide evidence set.
  for (let i=0;i<5;i++) {
    const first = await grade(f,'/sessions/' + await f.session(),false);
    assert.equal(first.q.questionId,wrong.q.questionId);
  }
  const revision = (await f.json('/progress')).revision;
  assert.equal((await f.json('/progress')).objectives[0].state === 'mastered',false);
  await grade(f,p); // Correcting the first question changes the latest result to four of five.
  const mastered = await f.json('/progress');
  assert.equal(mastered.objectives[0].state,'mastered');
  assert.equal(mastered.objectives[0].objectiveId,text.objectiveId);
  assert.ok(mastered.revision > revision);
  const run = await f.start(id);
  await f.json('/activities/' + run.activityRunId + '/complete',incomplete());
  assert.deepEqual(await f.json('/progress'),mastered);
  assert.deepEqual(mastered.unlockedActivityIds,[]);
});

test('SYS10 repeated correct answers on one question cannot manufacture mastery', async t => {
  const f = await fixture(t);
  const p = '/sessions/' + await f.session();
  for (const correct of [true,false,false,true,true]) await grade(f,p,correct);
  for (let i=0;i<6;i++) {
    const {q} = await grade(f,'/sessions/' + await f.session());
    assert.equal(q.questionId,'demo:question:lamp-a');
  }
  assert.notEqual((await f.json('/progress')).objectives[0].state,'mastered');
});

test('SYS11–14,29 asset fallback and activity recovery, uncertainty, completion and replay', async t => {
  const f = await fixture(t);
  const input = {topicId:'demo:topic:event-cards-order',requestedLanguage:'mr',purpose:'review'};
  const asset = await f.json('/assets/select',input);
  assert.deepEqual(asset,{assetId:'demo:asset:cards-image',selectedLanguage:'en',languageFallback:true,reason:'fallback'});
  assert.deepEqual(await f.json('/assets/select',input),asset);
  const id = await f.session();
  const run = await f.start(id);
  const fingerprint = () => f.db.prepare('SELECT fingerprint FROM activity_run_definitions WHERE run_id=?').get(run.activityRunId)!.fingerprint;
  const binding = fingerprint();
  assert.ok(binding);
  assert.equal(run.questions.length,3);
  assert.deepEqual(await f.start(id),run);
  const route = '/activities/' + run.activityRunId + '/complete';
  await f.json(route,{clientRequestId:randomUUID(),completion:'complete',responses:responses.map(r =>
    r.answer.kind === 'text' ? {...r,answer:{kind:'text',text:'unrelated synthetic wording'}} : r)},422);
  assert.deepEqual(await f.start(id),run);
  const request = {clientRequestId:randomUUID(),completion:'complete',responses};
  const scored = await f.json(route,request);
  assert.deepEqual(scored.score,{earned:3,possible:3});
  assert.deepEqual(await f.json(route,request),scored);
  assert.equal(fingerprint(),binding);
  const next = await f.start(id);
  assert.notEqual(next.activityRunId,run.activityRunId);
  const partial = await f.json('/activities/'+next.activityRunId+'/complete',incomplete());
  assert.equal(partial.score,undefined);
  const progress = await f.json('/progress');
  assert.deepEqual(progress,{revision:0,objectives:[],unlockedActivityIds:[]});
  const projection = JSON.stringify([asset,run,scored,partial,progress,await f.json('/sessions/'+id+'/questions')]);
  for (const hidden of ['correctOptionId','protectedAnswer','acceptedVariants','fingerprint','registryKey',
    'ledgerSecret','identitySecret','companion',f.server.capability,f.root]) assert.ok(!projection.includes(hidden));
});
