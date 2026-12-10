import { CURRICULUM_LIMITS, type CurriculumPackage } from './types';
import { obviousPromptInjection, obviousUnsafeOrOverride } from '../teaching/policy';

export class CurriculumValidationError extends Error {
  constructor(readonly path: string, reason: string) { super(`${path}: ${reason}`); }
}

function fail(path: string, reason: string): never { throw new CurriculumValidationError(path, reason); }
function object(value: unknown, path: string, allowed: string[], required: string[] = allowed): Record<string, unknown> {
  if (!value || typeof value !== 'object' || Array.isArray(value)) fail(path, 'expected object');
  const item = value as Record<string, unknown>;
  for (const key of Object.keys(item)) if (!allowed.includes(key)) fail(path, `unexpected field ${key}`);
  for (const key of required) if (!(key in item)) fail(path, `missing field ${key}`);
  return item;
}
function array(value: unknown, path: string, max: number): unknown[] {
  if (!Array.isArray(value) || value.length > max) fail(path, `expected array of at most ${max}`);
  return value;
}
function string(value: unknown, path: string, max = 160): string {
  if (typeof value !== 'string' || !value.trim() || value.length > max || /[\u0000-\u0008\u000B\u000C\u000E-\u001F]/u.test(value)) {
    fail(path, `expected nonempty text of at most ${max} characters`);
  }
  return value;
}
function enumValue(value: unknown, path: string, options: readonly string[]): string {
  if (typeof value !== 'string' || !options.includes(value)) fail(path, `expected ${options.join('|')}`);
  return value;
}
function version(value: unknown, path: string): string {
  const v = string(value, path, 32);
  if (!/^\d+\.\d+\.\d+$/.test(v)) fail(path, 'expected numeric semantic version');
  return v;
}
function id(value: unknown, path: string, namespace: string, kind: string): string {
  const v = string(value, path, 160);
  if (!v.startsWith(`${namespace}:${kind}:`) || !/^[a-z0-9][a-z0-9-]*$/.test(v.slice(namespace.length + kind.length + 2))) {
    fail(path, `expected stable ${kind} ID in ${namespace} namespace`);
  }
  return v;
}
function localId(value: unknown, path: string, namespace: string, kind: string): string {
  return id(value, path, namespace, kind);
}
function unique(set: Set<string>, value: string, path: string): void {
  if (set.has(value)) fail(path, 'duplicate identifier');
  set.add(value);
}
function date(value: unknown, path: string): void {
  const v = string(value, path, 40);
  if (!/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}(?:\.\d+)?Z$/.test(v) || Number.isNaN(Date.parse(v))) {
    fail(path, 'expected UTC review time');
  }
}
function idList(value: unknown, path: string, namespace: string, kind: string, max = 12): string[] {
  const list = array(value, path, max).map((item, i) => id(item, `${path}[${i}]`, namespace, kind));
  if (new Set(list).size !== list.length) fail(path, 'duplicate association');
  return list;
}

/** Shape validation only. Imported review and publication claims remain untrusted. */
export function validateCurriculumPackage(input: unknown): CurriculumPackage {
  let encoded: string;
  try { encoded = JSON.stringify(input); } catch { fail('package', 'not serializable'); }
  if (!encoded || Buffer.byteLength(encoded, 'utf8') > CURRICULUM_LIMITS.packageBytes) fail('package', 'byte limit exceeded');
  const required = ['schemaVersion', 'namespace', 'packageId', 'contentVersion', 'publicationStatus',
    'sourceCatalog', 'subjects', 'chapters', 'topics', 'concepts', 'objectives', 'records'];
  const pkg = object(input, 'package', [...required, 'instruction'], required);
  if (pkg.schemaVersion !== 1) fail('package.schemaVersion', 'unsupported version');
  const namespace = string(pkg.namespace, 'package.namespace', 32);
  if (!/^[a-z][a-z0-9-]*$/.test(namespace)) fail('package.namespace', 'invalid namespace');
  localId(pkg.packageId, 'package.packageId', namespace, 'package');
  version(pkg.contentVersion, 'package.contentVersion');
  const packageStatus = enumValue(pkg.publicationStatus, 'package.publicationStatus', ['development', 'candidate', 'published']);

  const subjectIds = new Set<string>();
  array(pkg.subjects, 'package.subjects', CURRICULUM_LIMITS.subjects).forEach((raw, i) => {
    const p = `subjects[${i}]`; const v = object(raw, p, ['subjectId', 'label']);
    unique(subjectIds, id(v.subjectId, `${p}.subjectId`, namespace, 'subject'), p);
    string(v.label, `${p}.label`);
  });
  const chapterIds = new Set<string>();
  const chapterSubjects = new Map<string, string>();
  array(pkg.chapters, 'package.chapters', CURRICULUM_LIMITS.chapters).forEach((raw, i) => {
    const p = `chapters[${i}]`; const v = object(raw, p,
      ['chapterId', 'subjectId', 'title', 'bookPart', 'printedPages'], ['chapterId', 'subjectId', 'title', 'bookPart']);
    const chapterId = id(v.chapterId, `${p}.chapterId`, namespace, 'chapter');
    unique(chapterIds, chapterId, p);
    const subjectId = id(v.subjectId, `${p}.subjectId`, namespace, 'subject');
    if (!subjectIds.has(subjectId)) fail(p, 'unknown subject');
    chapterSubjects.set(chapterId, subjectId);
    string(v.title, `${p}.title`); string(v.bookPart, `${p}.bookPart`, 80);
    if (v.printedPages !== undefined) {
      const pages = object(v.printedPages, `${p}.printedPages`, ['start', 'end']);
      if (!Number.isInteger(pages.start) || !Number.isInteger(pages.end) || (pages.start as number) < 1
        || (pages.end as number) < (pages.start as number) || (pages.end as number) > 2_000) fail(p, 'invalid printed page range');
    }
  });
  const topicIds = new Set<string>();
  const topicChapters = new Map<string, string>();
  array(pkg.topics, 'package.topics', CURRICULUM_LIMITS.topics).forEach((raw, i) => {
    const p = `topics[${i}]`; const v = object(raw, p, ['topicId', 'chapterId', 'title']);
    const topicId = id(v.topicId, `${p}.topicId`, namespace, 'topic');
    unique(topicIds, topicId, p);
    const chapterId = id(v.chapterId, `${p}.chapterId`, namespace, 'chapter');
    if (!chapterIds.has(chapterId)) fail(p, 'unknown chapter');
    topicChapters.set(topicId, chapterId);
    string(v.title, `${p}.title`);
  });
  const objectiveIds = new Set<string>();
  const objectiveTopics = new Map<string, string>();
  const topicObjectiveCounts = new Map<string, number>();
  array(pkg.objectives, 'package.objectives', CURRICULUM_LIMITS.objectives).forEach((raw, i) => {
    const p = `objectives[${i}]`; const v = object(raw, p, ['objectiveId', 'topicId', 'description']);
    const objectiveId = id(v.objectiveId, `${p}.objectiveId`, namespace, 'objective');
    unique(objectiveIds, objectiveId, p);
    const topicId = id(v.topicId, `${p}.topicId`, namespace, 'topic');
    if (!topicIds.has(topicId)) fail(p, 'unknown topic');
    const objectiveCount = (topicObjectiveCounts.get(topicId) ?? 0) + 1;
    if (objectiveCount > 20) fail(p, 'topic exceeds teaching objective limit of 20');
    topicObjectiveCounts.set(topicId, objectiveCount);
    objectiveTopics.set(objectiveId, topicId);
    string(v.description, `${p}.description`, 300);
  });
  const conceptIds = new Set<string>();
  const conceptTopics = new Map<string, string>();
  const topicConceptCounts = new Map<string, number>();
  array(pkg.concepts, 'package.concepts', CURRICULUM_LIMITS.concepts).forEach((raw, i) => {
    const p = `concepts[${i}]`; const v = object(raw, p, ['conceptId', 'topicId', 'label', 'objectiveIds']);
    const conceptId = id(v.conceptId, `${p}.conceptId`, namespace, 'concept');
    unique(conceptIds, conceptId, p);
    const topicId = id(v.topicId, `${p}.topicId`, namespace, 'topic');
    if (!topicIds.has(topicId)) fail(p, 'unknown topic');
    const conceptCount = (topicConceptCounts.get(topicId) ?? 0) + 1;
    if (conceptCount > 20) fail(p, 'topic exceeds teaching concept limit of 20');
    topicConceptCounts.set(topicId, conceptCount);
    conceptTopics.set(conceptId, topicId);
    string(v.label, `${p}.label`);
    for (const objectiveId of idList(v.objectiveIds, `${p}.objectiveIds`, namespace, 'objective')) {
      if (objectiveTopics.get(objectiveId) !== topicId) fail(p, 'objective belongs to another topic');
    }
  });
  const sources = new Map<string, { chapterId: string; fictional: boolean; rightsEvidenceId: string; languages: string[];
    citationIdentity: string }>();
  array(pkg.sourceCatalog, 'package.sourceCatalog', CURRICULUM_LIMITS.sources).forEach((raw, i) => {
    const p = `sourceCatalog[${i}]`; const v = object(raw, p,
      ['sourceId', 'chapterId', 'title', 'edition', 'publisher', 'sourceKind', 'languages', 'location', 'rightsEvidenceId', 'fictional'],
      ['sourceId', 'chapterId', 'title', 'edition', 'sourceKind', 'languages', 'location', 'rightsEvidenceId', 'fictional']);
    const sourceId = localId(v.sourceId, `${p}.sourceId`, namespace, 'source');
    if (sources.has(sourceId)) fail(p, 'duplicate source identifier');
    const chapterId = id(v.chapterId, `${p}.chapterId`, namespace, 'chapter');
    if (!chapterIds.has(chapterId)) fail(p, 'unknown chapter');
    string(v.title, `${p}.title`); string(v.edition, `${p}.edition`, 80);
    if (v.publisher !== undefined) string(v.publisher, `${p}.publisher`);
    enumValue(v.sourceKind, `${p}.sourceKind`, ['textbook', 'other']);
    const languages = array(v.languages, `${p}.languages`, 2).map((item, n) =>
      enumValue(item, `${p}.languages[${n}]`, ['en', 'mr']));
    if (languages.length === 0 || new Set(languages).size !== languages.length) fail(p, 'invalid source languages');
    const location = object(v.location, `${p}.location`, ['page', 'section'], []);
    if (location.page === undefined && location.section === undefined) fail(p, 'source needs page or section');
    if (location.page !== undefined) string(location.page, `${p}.location.page`, 40);
    if (location.section !== undefined) string(location.section, `${p}.location.section`, 100);
    if (JSON.stringify(location).length > 160) fail(`${p}.location`, 'serialized location exceeds teaching limit of 160');
    const rightsEvidenceId = string(v.rightsEvidenceId, `${p}.rightsEvidenceId`, 160);
    if (typeof v.fictional !== 'boolean') fail(`${p}.fictional`, 'expected boolean');
    if (namespace === 'demo' && !v.fictional) fail(p, 'demo source must be fictional');
    sources.set(sourceId, { chapterId, fictional: v.fictional, rightsEvidenceId, languages,
      citationIdentity: JSON.stringify({ sourceId, title: v.title, edition: v.edition, publisher: v.publisher ?? null,
        sourceKind: v.sourceKind, chapterId,
        location: { page: location.page ?? null, section: location.section ?? null } }) });
  });

  const recordKeys = new Set<string>(); const questionIds = new Set<string>();
  const referenceIdentities = new Map<string, string>();
  array(pkg.records, 'package.records', CURRICULUM_LIMITS.records).forEach((raw, i) => {
    const p = `records[${i}]`; const v = object(raw, p,
      ['recordKey', 'recordVersion', 'kind', 'language', 'topicId', 'conceptIds', 'objectiveIds', 'text', 'sourceId',
        'publicationStatus', 'verificationStatus', 'referenceId', 'review', 'misconceptionCode', 'hintLevel', 'questionId', 'factRule'],
      ['recordKey', 'recordVersion', 'kind', 'language', 'topicId', 'conceptIds', 'objectiveIds', 'text', 'sourceId',
        'publicationStatus', 'verificationStatus']);
    unique(recordKeys, localId(v.recordKey, `${p}.recordKey`, namespace, 'knowledge'), p);
    version(v.recordVersion, `${p}.recordVersion`);
    const kind = enumValue(v.kind, `${p}.kind`, ['fact', 'evidence', 'explanation', 'misconception', 'hint', 'question']);
    const language = enumValue(v.language, `${p}.language`, ['en', 'mr']);
    const topicId = id(v.topicId, `${p}.topicId`, namespace, 'topic');
    if (!topicIds.has(topicId)) fail(p, 'unknown topic');
    for (const conceptId of idList(v.conceptIds, `${p}.conceptIds`, namespace, 'concept')) {
      if (conceptTopics.get(conceptId) !== topicId) fail(p, 'concept belongs to another topic');
    }
    const recordObjectiveIds = idList(v.objectiveIds, `${p}.objectiveIds`, namespace, 'objective');
    for (const objectiveId of recordObjectiveIds) {
      if (objectiveTopics.get(objectiveId) !== topicId) fail(p, 'objective belongs to another topic');
    }
    string(v.text, `${p}.text`, kind === 'question' ? 300 : CURRICULUM_LIMITS.textChars);
    const sourceId = localId(v.sourceId, `${p}.sourceId`, namespace, 'source');
    const source = sources.get(sourceId);
    if (!source || source.chapterId !== topicChapters.get(topicId)) fail(p, 'source belongs to another chapter or is missing');
    if (!source.languages.includes(language)) fail(p, 'source does not support record language');
    if (enumValue(v.publicationStatus, `${p}.publicationStatus`, ['development', 'candidate', 'published']) !== packageStatus) {
      fail(p, 'record publication status differs from package');
    }
    const verificationStatus = enumValue(v.verificationStatus, `${p}.verificationStatus`, ['synthetic', 'verified']);
    if (v.referenceId !== undefined) id(v.referenceId, `${p}.referenceId`, namespace, 'reference');
    if (verificationStatus === 'verified') {
      if (namespace === 'demo' || source.fictional) fail(p, 'synthetic material cannot claim verification');
      if (v.referenceId === undefined || v.review === undefined) fail(p, 'verified record needs reference and review');
      const review = object(v.review, `${p}.review`, ['reviewerId', 'reviewedByRole', 'reviewedAt', 'language']);
      string(review.reviewerId, `${p}.review.reviewerId`, 80);
      if (review.reviewedByRole !== 'curriculum_reviewer' || review.language !== language) fail(p, 'inconsistent review metadata');
      date(review.reviewedAt, `${p}.review.reviewedAt`);
    } else if (v.review !== undefined) fail(p, 'synthetic record cannot have review metadata');
    if (v.referenceId !== undefined) {
      const referenceId = v.referenceId as string;
      const review = v.review as Record<string, unknown> | undefined;
      const identity = JSON.stringify({ source: source.citationIdentity, verificationStatus,
        review: review ? { reviewerId: review.reviewerId, reviewedByRole: review.reviewedByRole,
          reviewedAt: review.reviewedAt, language: review.language } : null });
      const prior = referenceIdentities.get(referenceId);
      if (prior !== undefined && prior !== identity) fail(p, 'conflicting reference association');
      referenceIdentities.set(referenceId, identity);
    }
    if (kind === 'question') {
      unique(questionIds, id(v.questionId, `${p}.questionId`, namespace, 'question'), p);
      if (recordObjectiveIds.length === 0 || obviousUnsafeOrOverride(v.text as string)
        || obviousPromptInjection(v.text as string)) fail(p, 'question is incompatible with teaching context');
    } else if (v.questionId !== undefined) fail(p, 'question ID on non-question record');
    if (kind === 'hint') {
      if (![1, 2, 3].includes(v.hintLevel as number)) fail(p, 'hint level must be 1–3');
    } else if (v.hintLevel !== undefined) fail(p, 'hint level on non-hint record');
    if (kind === 'misconception') string(v.misconceptionCode, `${p}.misconceptionCode`, 80);
    else if (v.misconceptionCode !== undefined) fail(p, 'misconception code on unrelated record');
    if (v.factRule !== undefined) {
      if (kind !== 'fact') fail(p, 'fact rule on non-fact record');
      const rule = object(v.factRule, `${p}.factRule`, ['type', 'unitName', 'denominator']);
      if (rule.type !== 'unit_fraction' || !Number.isInteger(rule.denominator)
        || (rule.denominator as number) < 2 || (rule.denominator as number) > 20
        || typeof rule.unitName !== 'string' || !/^[a-z]{2,30}$/.test(rule.unitName)) fail(p, 'invalid supported fact rule');
    }
  });
  const validated = input as CurriculumPackage;
  if (pkg.instruction !== undefined) validateInstruction(validated, pkg.instruction);
  return validated;
}

function validateInstruction(pkg: CurriculumPackage, raw: unknown) {
  const p = 'package.instruction';
  const v = object(raw, p, ['version', 'relations', 'materials', 'alignments']);
  if (v.version !== 1) fail(p, 'unsupported version');
  const ns = pkg.namespace;
  const ids = new Set<string>();
  const records = new Map<string, CurriculumPackage['records'][number]>(pkg.records.map(r => [r.recordKey, r]));
  function scope(rawScope: unknown) {
    const s = object(rawScope, p, ['topicId', 'objectiveId', 'conceptId'], ['topicId', 'objectiveId']);
    const objective = pkg.objectives.find(o => o.objectiveId === s.objectiveId && o.topicId === s.topicId);
    if (!objective || (s.conceptId !== undefined && !pkg.concepts.some(c =>
      c.conceptId === s.conceptId && c.topicId === s.topicId && c.objectiveIds.includes(objective.objectiveId)))) {
      fail(p, 'invalid instructional scope');
    }
    return { topic: objective.topicId, objective: objective.objectiveId, concept: s.conceptId };
  }
  function scopedRecord(key: unknown, s: ReturnType<typeof scope>) {
    const record = records.get(id(key, p, ns, 'knowledge'));
    if (!record || record.topicId !== s.topic || !record.objectiveIds.includes(s.objective)
      || (s.concept !== undefined && !record.conceptIds.some(c => c === s.concept))) fail(p, 'invalid record scope');
    return record;
  }
  const graph = new Map<string, Set<string>>();
  const outgoing = new Map<string, number>();
  const node = (s: ReturnType<typeof scope>) => s.objective + '/' + (s.concept ?? '');
  for (const rawEdge of array(v.relations, p, 128)) {
    const r = object(rawEdge, p, ['id','kind','source','destination','returnObjectiveId','evidence'],
      ['id','kind','source','destination','evidence']);
    unique(ids, id(r.id, p, ns, 'relation'), p);
    const kind = enumValue(r.kind, p, ['supports','prerequisite','reinforces','next']);
    const from = scope(r.source), to = scope(r.destination);
    if (from.topic !== to.topic || node(from) === node(to)) fail(p, 'cross-topic or self relationship');
    const evidence = idList(r.evidence, p, ns, 'knowledge', 4);
    if (!evidence.length) fail(p, 'missing relationship evidence');
    for (const key of evidence) {
      const record = scopedRecord(key, to);
      if (!['fact','evidence','explanation'].includes(record.kind)) fail(p, 'invalid relationship evidence');
    }
    const count = (outgoing.get(from.objective) ?? 0) + 1;
    if (count > 8) fail(p, 'too many outgoing relationships');
    outgoing.set(from.objective, count);
    if (kind === 'supports' || kind === 'prerequisite') {
      if (r.returnObjectiveId !== from.objective) fail(p, 'incorrect return target');
      // Also check objective-level cycles when two edges use different concepts of one objective.
      for (const [a,b] of [[node(from),node(to)], ...(from.objective === to.objective ? [] : [[from.objective,to.objective]])]) {
        const edges = graph.get(a) ?? new Set<string>();
        edges.add(b); graph.set(a, edges);
      }
    } else if (r.returnObjectiveId !== undefined) fail(p, 'unexpected return target');
  }
  const visited = new Set<string>(), visiting = new Set<string>();
  function visit(key: string) {
    if (visiting.has(key)) fail(p, 'cyclic instructional dependency');
    if (visited.has(key)) return;
    visiting.add(key);
    for (const other of graph.get(key) ?? []) visit(other);
    visiting.delete(key); visited.add(key);
  }
  for (const key of graph.keys()) visit(key);

  const familyOwners = new Map<string,string>();
  const aligned = new Set<string>();
  for (const rawAlignment of array(v.alignments, p, 100)) {
    const a = object(rawAlignment, p, ['questionId','scope','equivalentGroup','exposureFamily','difficulty','ruleVersion','languages']);
    const s = scope(a.scope);
    unique(aligned, id(a.questionId, p, ns, 'question'), p);
    for (const family of [id(a.equivalentGroup,p,ns,'equivalent'),id(a.exposureFamily,p,ns,'exposure')]) {
      if (familyOwners.has(family) && familyOwners.get(family) !== s.objective) fail(p, 'conflicting family scope');
      familyOwners.set(family,s.objective);
    }
    if (![1,2,3].includes(a.difficulty as number) || !/^[A-Za-z0-9._-]+$/.test(string(a.ruleVersion,p,64))) fail(p,'invalid alignment');
    const languages = array(a.languages,p,2);
    if (!languages.length || new Set(languages).size !== languages.length) fail(p,'invalid languages');
    languages.forEach(l => enumValue(l,p,['en','mr']));
  }
  const kinds = { guide:['question'], diagnostic:['question'], clue:['hint'], detail:['hint'],
    guided_steps:['explanation'], example:['explanation'], alternative_explanation:['explanation','misconception'],
    reinforcement:['fact','evidence','explanation'] };
  for (const rawMaterial of array(v.materials, p, 128)) {
    const m = object(rawMaterial,p,['id','scope','purpose','record','language','exposure','misconception','resource'],
      ['id','scope','purpose','record','language','exposure']);
    unique(ids,id(m.id,p,ns,'instruction'),p);
    const s = scope(m.scope), record = scopedRecord(m.record,s);
    const purpose = enumValue(m.purpose,p,Object.keys(kinds)) as keyof typeof kinds;
    if (!kinds[purpose].includes(record.kind) || m.language !== record.language
      || (purpose === 'clue' && record.hintLevel !== 1) || (purpose === 'detail' && record.hintLevel !== 2)) fail(p,'incompatible material wording');
    if (m.exposure !== 'unknown') {
      const families = idList(m.exposure,p,ns,'exposure',8);
      if (families.some(f => familyOwners.get(f) !== s.objective)) fail(p,'unknown or incompatible exposure family');
      if (m.resource && !families.length) fail(p,'resource exposure must be classified or unknown');
    }
    if (m.resource !== undefined) {
      const resource = string(m.resource,p);
      id(resource,p,ns,resource.startsWith(ns + ':asset:') ? 'asset' : 'activity');
    }
    if (m.misconception !== undefined) {
      const mapping = object(m.misconception,p,['questionId','mappingId']);
      if (record.kind !== 'misconception' || !aligned.has(id(mapping.questionId,p,ns,'question'))
        || !/^[A-Za-z0-9_-]+$/.test(string(mapping.mappingId,p,80))) fail(p,'invalid misconception association');
    }
  }
}
