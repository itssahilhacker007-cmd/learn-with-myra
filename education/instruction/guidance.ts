import { CURRICULUM_LIMITS } from '../curriculum/types';
import { lexicalTokens } from '../curriculum/retrieve';
import { obviousPromptInjection, obviousUnsafeOrOverride } from '../teaching/policy';
import type { ObjectiveId, QuestionId } from '../../shared/education/contracts.v1';
import type { Environment, InstructionRequest, NextStep } from './commandRepo';
import type { ObjectiveEvidence } from './evidence';
import { materialSeal } from './exposureRepo';
import type { Alignment, Material } from './types';

type Event = { kind: string; revision: number; consumed: boolean };

// A gap blocks generic explanation until a provable reset. No prose or request identity comparisons.
export function explanationCount(events: Event[], revision: number) {
  let count = 0, previous = 0;
  for (const event of events) {
    if (event.revision !== previous + 1) count = 2;
    previous = event.revision;
    switch (event.kind) {
      case 'start': count = previous === 1 ? 0 : 2; break;
      case 'doubt': case 'reply': case 'return': count = 0; break;
      case 'continue': if (event.consumed) count = 0; break;
      case 'explain': count = Math.min(2, count + 1); break;
      case 'help': case 'check': case 'finish': break;
      default: count = 2;
    }
  }
  return previous === revision ? count : 2;
}

export type ProjectedStep = { kind: InstructionRequest['kind']; next: NextStep };

export function canExplain(e: Environment, revision: number, projected?: ProjectedStep) {
  const events = e.db.prepare(`SELECT c.kind,c.result_revision,k.consumed_request IS NOT NULL AS consumed
    FROM instruction_commands c LEFT JOIN instruction_checks k
      ON k.learner_id=c.learner_id AND k.session_id=c.session_id AND k.consumed_request=c.request_id
    WHERE c.learner_id=? AND c.session_id=? AND c.state='completed' ORDER BY c.result_revision`)
    .all(e.owner.learnerId, e.sessionId)
    .map(row => ({ kind: String(row.kind), revision: Number(row.result_revision), consumed: row.consumed === 1 }));
  // advance() captures controls before changing the pending row to completed.
  if (projected) events.push({ kind: projected.kind, revision, consumed: projected.next.sequence !== undefined });
  return explanationCount(events, revision) < 2;
}

export function rotateExplanation(e: Environment, candidates: Material[], materials: Material[],
  projected?: ProjectedStep) {
  const locator = projected?.next.locator;
  const recent = e.db.prepare(`SELECT json_extract(result_descriptor,'$.id') AS id,
    json_extract(result_descriptor,'$.seal') AS seal FROM instruction_commands
    WHERE learner_id=? AND session_id=? AND state='completed'
      AND json_extract(result_descriptor,'$.kind')='material'
    ORDER BY result_revision DESC LIMIT ?`)
    .all(e.owner.learnerId, e.sessionId, locator?.kind === 'material' ? 2 : 3);
  if (locator?.kind === 'material') recent.unshift({ id: locator.id, seal: locator.seal });
  function wording(m: Material) {
    return e.index.recordsFor('objective', m.scope.objectiveId).find(r => r.recordKey === m.record)?.text;
  }
  const history: string[] = [];
  for (const row of recent) {
    const m = materials.find(m => m.id === row.id);
    if (!m || materialSeal(e.index, m) !== row.seal) return;
    const text = wording(m);
    if (!text) return;
    history.push(text);
  }
  return chooseVariant(candidates, history, wording);
}

export function chooseVariant<T>(ordered: T[], history: string[], wording: (item: T) => string | undefined) {
  let fallback: T | undefined;
  for (const item of ordered) {
    const text = wording(item);
    if (!text || text === history[0]) continue;
    if (!history.includes(text)) return item;
    fallback ??= item;
  }
  return fallback;
}

export function supportControls(revision: number, slots: number, returnable: boolean) {
  const capacity = Math.min(128 - revision, slots);
  return { finish: capacity >= 1, return: returnable && capacity >= 2, optional: returnable && capacity >= 3 };
}

export function rankPractice(aligned: Alignment[], evidence: Pick<ObjectiveEvidence, 'signal' | 'outcomes'>,
  uses: ReadonlyMap<QuestionId, number>, families: ReadonlySet<string>, globalUnknown: boolean) {
  const used = new Set([...uses.keys(), ...evidence.outcomes.map(o => o.questionId)]);
  const groups = new Set(aligned.filter(a => used.has(a.questionId)).map(a => a.equivalentGroup));
  const unknown = globalUnknown || !families.size || families.has('unknown')
    || [...used].some(id => !aligned.some(a => a.questionId === id));
  const target = evidence.signal === 'mixed_evidence' || evidence.signal === 'recent_success' ? 2 : 1;
  return aligned.map(a => ({
    id: a.questionId,
    keys: [families.has(a.exposureFamily) ? 2 : Number(unknown), Number(groups.has(a.equivalentGroup)),
      Number(used.has(a.questionId)), uses.get(a.questionId) ?? 0, Math.abs(a.difficulty - target), a.difficulty],
  })).sort((a, b) => {
    for (let i = 0; i < a.keys.length; i++) if (a.keys[i] !== b.keys[i]) return a.keys[i] - b.keys[i];
    return a.id < b.id ? -1 : a.id > b.id ? 1 : 0;
  });
}

export function practiceQuestion(e: Environment, objective: ObjectiveId, aligned: Alignment[], evidence: ObjectiveEvidence) {
  if (!aligned.length) return;
  const rows = e.db.prepare(`SELECT question_id, count(*) AS uses FROM question_issues
    WHERE learner_id=? AND session_id=? AND objective_id=? AND curriculum_digest=? AND assessment_rule_version=?
    GROUP BY question_id`).all(e.owner.learnerId, e.sessionId, objective, e.index.digest, evidence.ruleVersion);
  const uses = new Map(rows.map(row => [row.question_id as QuestionId, Number(row.uses)]));
  const exposures = e.db.prepare(`SELECT objective_key,family_key FROM instruction_exposures WHERE learner_id=?
    AND ((objective_key=? AND digest_key=?) OR (objective_key='*' AND digest_key='*'))`)
    .all(e.owner.learnerId, objective, e.index.digest);
  const families = new Set(exposures.filter(r => r.objective_key === objective).map(r => String(r.family_key)));
  return rankPractice(aligned.filter(a => a.ruleVersion === evidence.ruleVersion), evidence, uses, families,
    exposures.some(r => r.objective_key === '*' && r.family_key === 'unknown'))[0]?.id;
}

// Whole utterances only. These forms select a delivery preference, never a grade.
const forms = {
  pause: ['i need a break','can we pause','pause','stop for now','मला थोडा वेळ हवा आहे','thamba'],
  reread: ['read again','read that again','read it again','read this again','reread','reread that','repeat that exactly',
    'say that again','पुन्हा वाचा','पुन्हा वाचून दाखव','punha vacha','punha vachun dakhav'],
  recover: ['explain again','explain that again','explain it again','explain this again','explain differently',
    'explain in another way','explain that differently','explain it differently',
    'give a different explanation','punha explain kara','punha samjavun sanga','पुन्हा समजावून सांग','पुन्हा explain करा'],
  simpler: ['i did not understand',"i didn't understand",'i do not understand',"i don't understand",
    'can you make it easier','make it easier','this is difficult','you are explaining too fast',
    'slow down','please slow down','mala samajla nahi','mala samajala nahi','mala ha part samajla nahi',
    'thoda easy sang','थोडं सोपं सांग','मला समजले नाही',
    'मला समजलं नाही','पुन्हा सांगा'],
  example: ['another example','give another example','give me another example','ajun ek example dya','आणखी एक उदाहरण द्या'],
  change: ['i am bored',"i'm bored",'can we do something different','मला कंटाळा आला आहे'],
  observe: ['i already know this','मला हे आधीच माहीत आहे','let me try','ask me a question'],
  recap: ['quick recap','can we recap','summarize this','थोडक्यात सांग'],
  predict: ['what happens next','can i predict','पुढे काय होते'],
  meaning: ['what does that mean','what does this mean','याचा अर्थ काय'],
  bounds: ['is that always true','is this always true','हे नेहमी खरे असते का'],
  reason: ['why','how','why does it happen','why is that','how does it happen','he kasa hota','he kase hote',
    'why asa hota','का','कसे','कसं','हे कसे होते','हे कसं होतं','असं का होतं'],
} as const;
export type ConversationMove = keyof typeof forms;
const moves = new Map<string, ConversationMove>();
for (const key of Object.keys(forms) as ConversationMove[]) {
  for (const phrase of forms[key]) moves.set(phrase, key);
}

function normalize(text: string) {
  return text.normalize('NFKC').toLowerCase().replace(/’/gu,"'").replace(/\s+/gu,' ').trim();
}

export function conversationMove(text: string) {
  const phrase = normalize(text).replace(/[?!.।]+$/u,'').trim().replace(/^please | please$/gu,'');
  if (/^(?:can|could) you (?:please )?explain(?: it| this| that)? again$/u.test(phrase)) return 'recover';
  if (/^(?:can|could) you (?:please )?read(?: it| this| that)? again$/u.test(phrase)) return 'reread';
  return moves.get(phrase);
}

// In the model lesson a turn is described, but no cause of rotation is established.
// A lexical match does not establish a cause. Leave causal extensions uncommitted.
export function asksForRotationCause(text: string) {
  const value = normalize(text);
  return /\b(?:why|what makes|what causes|how come)\b/u.test(value)
    && /\b(?:turn(?:s|ing)?|spin(?:s|ning)?|rotat(?:e|es|ing|ion))\b/u.test(value);
}

// Only complete, short requests can inherit the current lesson without a subject word.
// These are conversation forms, never evidence of understanding or a topic classifier.
const followUp = /^(?:(?:please )?(?:why|how|again|what changes|what moves|how does (?:it|that|this) (?:happen|work)|why is that|another example|(?:can you |could you )?(?:explain|clarify|show me)(?: this| that| it)?(?: again| more simply)?)(?: please)?|का|कसे|कसं|हे कसे होते|हे कसं होतं|काय हलते|काय हलतं|पुन्हा समजावून सांग|पुन्हा सांगा|पुन्हा explain करा)$/u;
const framing = new Set((
  'a an the and or if in on of for about from to when where what why how which does do did can could would ' +
  'is are was were be it that this they i we you my our please explain tell me show again happens happen ' +
  'changes change stays stay still ' +
  'हे हा ही ह्या या ते तो ती का काय कसे कशी कसा कसं कधी कुठे आहे आहेत होते होतं होतो तर जर ' +
  'मला सांगा सांग पुन्हा समजावून करा आणि'
).split(' '));

// Small vocabulary bridges for ordinary learner wording. A bridge only counts when
// the same idea occurs in the admitted objective, never as a new curriculum link.
const wordGroups = [
  'lamp lamps diva divyakade divya दिवा दिव्याचा दिव्याची दिव्याकडे दिव्याला दिव्याच्या',
  'mark marks marked spot dot khun khoon खूण खुणेवर खुण',
  'light lights lit bright shines shine ujalte ujalali उजळते उजळलेली प्रकाश',
  'turn turns turning spin spins spinning rotate rotates rotation firte firto phirte phirto फिरते फिरतो फिरवले फिरवलं',
  'ball globe chendu gola चेंडू गोल गोळा', 'face faces facing', 'fixed stationary स्थिर', 'side baju baaju बाजू', 'moon चंद्र',
].map(group => group.split(' '));
const terms = new Map(wordGroups.flatMap(group => group.map(word => [word, group[0]] as const)));
const term = (word: string) => terms.get(word) ?? word;

export function doubtScope(text: string, evidence: readonly string[]) {
  const normalized = normalize(text);
  if (obviousUnsafeOrOverride(normalized) || obviousPromptInjection(normalized)) return 'unsafe';
  const move = conversationMove(normalized);
  if (move && evidence.some(text => text.trim())) return 'in_scope';
  const words = normalized.match(/[a-z0-9]+|[\u0900-\u0963\u0966-\u097f]+/gu) ?? [];
  // Never authorize a truncated prefix or silently discard a second request.
  if (!words.length || words.length > CURRICULUM_LIMITS.lexicalTokens
    || /[^a-z0-9\u0900-\u097f\s,?!.]/u.test(normalized)
    || /[?!.।]\s*[a-z0-9\u0900-\u0963]/u.test(normalized)) return 'ambiguous';
  const anchors = new Set(evidence.flatMap(record => lexicalTokens(record))
    .filter(word => !framing.has(word)).map(term));
  if (/\b(?:and|or|also|then)\b|(?:आणि|किंवा)|,/u.test(normalized)) return 'ambiguous';
  const subjects = words.filter(word => !framing.has(word) && !(word === 'makes' && normalized.startsWith('what makes ')));
  if (anchors.size && (followUp.test(words.join(' ')) ||
    (subjects.length && subjects.every(word => anchors.has(term(word)))
      && !/\b(?:why|what|how|where|when|which)\b.*\b(?:why|what|how|where|which|when (?:does|is|can))\b/u.test(normalized)))) return 'in_scope';

  // These cues choose a redirect instead of clarification. Neither path can generate.
  if (/\b(?:won|winner|match|score|cricket|football|movie|film|celebrity|song|actor|actress|weather|news)\b|सामना|क्रिकेट|चित्रपट|जिंकले|जिंकला/u.test(normalized)) {
    return 'off_topic';
  }
  return 'ambiguous';
}

// Assess the whole reply before choosing any action. Only ungraded declarations
// may use these observation words. They never extend generation authority.
const observationWords = new Set((
  'see saw think guess believe notice noticed looks like maybe probably because not no yes both other opposite ' +
  'near far closer farther dark brighter darker moves move moving around towards away stays same left right ' +
  'दिसते दिसतो दिसत आहे वाटते वाटतं नाही बाजूला हलतो हलते फिरतो फिरत प्रकाशात ' +
  'mala diste disto disat ahe aahe vatte vatate nahi watta hoti hote hoto'
).split(' '));
const shortAnswer = /^(?:yes|no|maybe|both|left|right|the other one|i (?:am not sure|do not know|don't know)|हो|नाही|दोन्ही|डावी|उजवी|मला माहीत नाही|ho|nahi|donhi|mala mahit nahi)$/u;

export function replyIntent(text: string, evidence: readonly string[]) {
  const value = normalize(text);
  const scope = doubtScope(value,evidence);
  if (scope === 'unsafe' || !evidence.length) return scope;
  const phrase = value.replace(/[!.।]+$/u,'').trim();
  if (conversationMove(value) || followUp.test(phrase) || /[?]|^(?:why|how|what|who|where|which|tell me|show me|explain|can you|could you|please)\b|(?:^|\s)(?:का|काय|कसे|कसं|कसा|कशी|सांगा|सांग|kara|sang|kasa|kase)(?:\s|$)/u.test(phrase)) {
    return scope;
  }
  if (shortAnswer.test(phrase)) return 'participation';
  if (scope === 'off_topic' || /^(?:i want|play|order|buy|open|send|download)\b/u.test(phrase)) return 'off_topic';
  if (!/^[a-z0-9\u0900-\u0963\u0966-\u097f ]+$/u.test(phrase)
    || /\b(?:and|or|also|then|plus|but)\b|आणि|किंवा/u.test(phrase)) return 'ambiguous';
  const words = phrase.split(' ');
  if (words.length > CURRICULUM_LIMITS.lexicalTokens) return 'ambiguous';
  const anchors = new Set(evidence.flatMap(lexicalTokens).filter(w=>!framing.has(w)).map(term));
  const grounded = (w:string) => anchors.has(term(w));
  return words.some(grounded) && words.every(w=>grounded(w) || framing.has(w) || observationWords.has(w))
    ? 'participation' : 'ambiguous';
}
