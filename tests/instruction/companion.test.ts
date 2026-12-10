import assert from 'node:assert/strict';
import test from 'node:test';
import base from '../../fixtures/education/curriculum.v1.synthetic.json';
import { fictionalAuthorities, fictionalInstructionPackage } from '../../fixtures/education/instruction.synthetic';
import { loadSyntheticPackage, publishPackage, stagePackage } from '../../education/curriculum/ingest';
import { CurriculumIndex } from '../../education/curriculum/index';
import { resolveRelations, resolveMaterial } from '../../education/instruction/relationships';
import { withSyntheticLearningDatabase } from '../../fixtures/education/learning-services.synthetic';
import { createLearningSession } from '../../education/storage/sessionRepo';

const load = (pkg: ReturnType<typeof fictionalInstructionPackage>) => loadSyntheticPackage(JSON.stringify(pkg),fictionalAuthorities);
test('legacy compatibility; instructional associations are cloned, frozen and digest-bound', () => {
  assert.equal(new CurriculumIndex(loadSyntheticPackage(JSON.stringify(base))).instruction(),undefined);
  const pkg = fictionalInstructionPackage();
  const first = load(pkg);
  assert.ok(Object.isFrozen(first.package.instruction!.relations[0].destination));
  pkg.instruction.alignments[0].difficulty = 2;
  assert.notEqual(load(pkg).digest,first.digest);
  const index = new CurriculumIndex(first);
  index.instruction()!.materials.length = 0;
  assert.equal(index.instruction()!.materials.length,7);
  assert.throws(() => publishPackage(stagePackage(JSON.stringify(pkg)),{lookup:() => undefined}), /synthetic/);
  assert.throws(() => loadSyntheticPackage(JSON.stringify(pkg)), /assessment catalog required/);
});

type Fixture = ReturnType<typeof fictionalInstructionPackage>;
const invalid: [string, (p: Fixture) => void][] = [
  ['dangling evidence',p => {p.instruction.relations[0].evidence = ['demo:knowledge:absent'];}],
  ['duplicate identity',p => {p.instruction.relations.push(p.instruction.relations[0]);}],
  ['foreign namespace',p => {p.instruction.materials[0].id = 'other:instruction:guide';}],
  ['self dependency',p => {p.instruction.relations[0].source = p.instruction.relations[0].destination;}],
  ['cycle',p => {const e=p.instruction.relations[0];p.instruction.relations.push({...e,id:'demo:relation:back',source:e.destination,destination:e.source});}],
  ['cross topic',p => {p.instruction.relations[0].source={topicId:'demo:topic:event-cards-order',objectiveId:'demo:objective:order-cards'};}],
  ['return target',p => {p.instruction.relations[0].returnObjectiveId='demo:objective:describe-turning';}],
  ['ninth outgoing edge',p => {for(let i=0;i<8;i++) p.instruction.relations.push({...p.instruction.relations[0],id:`demo:relation:extra-${i}`});}],
  ['wrong material scope',p => {p.instruction.materials[0].scope=p.instruction.relations[1].source;}],
  ['mismatched wording kind',p => {p.instruction.materials[0].record='demo:knowledge:lamp-fact-en';}],
  ['undeclared translation',p => {p.instruction.materials[0].language='mr';}],
  ['embedded wording',p => {Object.assign(p.instruction.materials[0],{text:'replacement'});}],
  ['foreign exposure family',p => {p.instruction.materials[0].exposure=['demo:exposure:unmapped'];}],
  ['wrong family namespace',p => {Object.assign(p.instruction.alignments[0],{exposureFamily:p.instruction.alignments[0].equivalentGroup});}],
  ['difficulty',p => {Object.assign(p.instruction.alignments[0],{difficulty:4});}],
  ['unknown question',p => {p.instruction.alignments[1].questionId='demo:question:absent';}],
  ['rule mismatch',p => {p.instruction.alignments[1].ruleVersion='old';}],
  ['objective mismatch',p => {p.instruction.alignments[1].scope=p.instruction.relations[1].source;}],
  ['invalid assessment language',p => {Object.assign(p.instruction.alignments[1],{languages:['mixed']});}],
  ['wrong misconception',p => {p.instruction.materials[5].misconception!.mappingId='unsupported';}],
  ['draft resource',p => {p.instruction.materials[4].resource='demo:asset:draft-image';}],
  ['wrong resource objective',p => {p.instruction.materials[4].resource='demo:asset:cards-image';}],
  ['resource path',p => {Object.assign(p.instruction.materials[4],{resource:'./lamp.png'});}],
];
for (const [label, change] of invalid) test('reject '+label, () => {
  const pkg = fictionalInstructionPackage(); change(pkg);
  assert.throws(() => load(pkg));
});

test('cross-package catalogs rejected; missing multimedia authority leaves compatible material usable', () => {
  const pkg = fictionalInstructionPackage(), raw = JSON.stringify(pkg);
  const foreign = fictionalAuthorities(new CurriculumIndex(loadSyntheticPackage(JSON.stringify(base))));
  assert.throws(() => loadSyntheticPackage(raw,() => foreign), /Matching authoritative/);
  assert.doesNotThrow(() => loadSyntheticPackage(raw,i => ({assessment:fictionalAuthorities(i).assessment})));
});

test('resolve one authorized hop and exact localized material with declared resource exposure', async () =>
  withSyntheticLearningDatabase(({db,learners}) => {
    const index = new CurriculumIndex(load(fictionalInstructionPackage()));
    const owner = learners[0].context, now = 1500;
    const subjectId = 'demo:subject:science', chapterId = 'demo:chapter:lamp-globe', topicId = 'demo:topic:lamp-globe-model';
    const objective = 'demo:objective:describe-light', turning = 'demo:objective:describe-turning';
    const start = (objectiveId?: typeof turning | typeof objective) => createLearningSession(db,owner,index,
      {subjectId,chapterId,topicId,requestedLanguage:'mr',objectiveId},1000,5000).sessionId;
    const wide = start(), bound = start(turning);
    const [edge] = resolveRelations(db,owner,index,wide,turning,undefined,'prerequisite',now);
    assert.equal(edge.returnObjectiveId,turning);
    assert.equal(edge.destination.objectiveId,objective);
    assert.deepEqual(resolveRelations(db,owner,index,bound,turning,undefined,'prerequisite',now),[]);
    assert.throws(() => resolveRelations(db,owner,index,bound,objective,undefined,'supports',now));
    const [support] = resolveRelations(db,owner,index,start(objective),objective,undefined,'supports',now);
    assert.equal(support.destination.conceptId,'demo:concept:lit-side');
    assert.deepEqual(support.languages,['en','mr']);
    const exact = resolveMaterial(db,owner,index,wide,objective,'demo:instruction:small-clue-mr',now)!;
    assert.equal(exact.text,base.records.find(r => r.recordKey === exact.recordKey)!.text);
    assert.deepEqual([exact.trust,exact.actualLanguage,exact.fallback],['synthetic','mr',false]);
    assert.equal(resolveMaterial(db,owner,index,wide,objective,'demo:instruction:worked',now),null);
    const fallback = resolveMaterial(db,owner,index,wide,objective,'demo:instruction:worked',now,true)!;
    assert.deepEqual([fallback.actualLanguage,fallback.fallback,fallback.resourceStatus,fallback.resourceId],['en',true,'unavailable',undefined]);
    const resource = resolveMaterial(db,owner,index,wide,objective,'demo:instruction:worked',now,true,fictionalAuthorities(index))!;
    assert.deepEqual([resource.resourceId,resource.exposure],['demo:asset:lamp-image',['demo:exposure:facing']]);
    assert.doesNotMatch(JSON.stringify(resource), /registryKey|protectedAnswer/);
  }));
