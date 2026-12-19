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
