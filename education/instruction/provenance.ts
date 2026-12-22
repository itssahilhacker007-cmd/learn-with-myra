import type { QuestionId } from '../../shared/education/contracts.v1';
import type { CurriculumIndex } from '../curriculum/index';
import type { StudentDatabase } from '../storage/sqlite';
import type { Environment } from './commandRepo';
import type { EvidenceOrigin } from './evidence';
import { contentSeal, materialSeal, pinnedQuestion } from './exposureRepo';
import { instructionalSession } from './scope';
import type { Alignment, Material } from './types';

const unknown = 'legacy_independence_unknown';
type Prior = {
  identical: boolean; attempted: boolean; equivalent: boolean; family: boolean;
  objectiveUnknown: boolean; globalUnknown: boolean;
};
type OriginInput = { kind: 'ungraded' } | {
  kind: 'assessment';
  bindingVerified: boolean;
  ordered: boolean;
  assistance: 'verified_before_issue' | 'verified_before_commit' | 'unproven';
  prior: Prior;
  proof?: {
    coverage: boolean; lineage: boolean; fresh: boolean; protection: boolean;
    noAidThroughCommit: boolean; revalidated: boolean;
  };
};

/** Policy only. The runtime has no coverage authority and never supplies a proof. */
export function classifyOrigin(input: OriginInput): EvidenceOrigin {
  if (input.kind === 'ungraded') return 'ungraded';
  if (!input.bindingVerified || !input.ordered) return unknown;
  if (input.assistance === 'verified_before_issue' || input.assistance === 'verified_before_commit') {
    return 'known_assisted';
  }
  const p = input.proof;
  const prior = input.prior;
  return p?.coverage && p.lineage && p.fresh && p.protection && p.noAidThroughCommit && p.revalidated
    && prior.identical === false && prior.attempted === false && prior.equivalent === false
    && prior.family === false && prior.globalUnknown === false && prior.objectiveUnknown === false
    ? 'known_independent' : unknown;
}

// Closed synthetic fixture pairs only. Never derive this list from package declarations.
// Each entry pins one curriculum snapshot, material + record + resource, alignment
// and protected question (including its language variants and curriculum authority).
const lampAEnglishPins: ReadonlySet<string> = new Set([
  '8159431a5520ff10f3b932c89505635cbbf70a1e68613cd1b562c2cab62f086b', // worked, base
  'e2de4d4f7a9648a364fd25c52dbab3a4614e0a132e7c85e3258a54baebda5732', // worked, shared sibling fixture
  'c6cf2b71855fa4a8a305cee47d611f1e80a415ec673777e0bbb5e60574a95615', // worked, synthetic API
  'ccd5f4ffc74fe837e7df7e3f106b970e374bb1f0a50379f03a2592fcfe47edac', // small-clue, facing fixture
]);

function assistancePin(index: CurriculumIndex, material: Material, alignment: Alignment) {
  if (index.trust !== 'synthetic' || material.language !== 'en' || alignment.questionId !== 'demo:question:lamp-a'
    || (material.id !== 'demo:instruction:worked' && material.id !== 'demo:instruction:small-clue')) return;
  const pin = contentSeal('instruction-aid-v1',[materialSeal(index,material),alignment,
    contentSeal('question',pinnedQuestion(index,alignment.questionId))]);
  return lampAEnglishPins.has(pin) ? pin : undefined;
}

// At most 100 opaque hashes under the existing alignment limit. A sibling
// definition change must not invalidate the exact item's earlier disclosure.
export function aidPins(index: CurriculumIndex, material: Material) {
  if (material.exposure === 'unknown') return;
  const pins = index.instruction()!.alignments.flatMap(a => {
    const pin = assistancePin(index,material,a);
    return pin ? [pin] : [];
  });
  return pins.length ? pins : undefined;
}

export function priorExposure(e: Environment, alignment: Alignment): Prior {
  const {db,index,owner,sessionId,now} = e;
  const objective = alignment.scope.objectiveId;
  const {learnerId} = instructionalSession(db,owner,index,sessionId,objective,now);
  const previous = db.prepare(`SELECT question_id, max(state='answered') AS attempted FROM question_issues
    WHERE learner_id=? AND objective_id=? AND curriculum_digest=? GROUP BY question_id`)
    .all(learnerId,objective,index.digest);
  const same = previous.find(q => q.question_id === alignment.questionId);
  const markers = db.prepare(`SELECT objective_key,family_key FROM instruction_exposures WHERE learner_id=?
    AND ((objective_key=? AND digest_key=?) OR (objective_key='*' AND digest_key='*'))`)
    .all(learnerId,objective,index.digest);
  const group = new Set(index.instruction()!.alignments.filter(a => a.questionId !== alignment.questionId
    && a.scope.objectiveId === objective && a.equivalentGroup === alignment.equivalentGroup).map(a => a.questionId));
  return {
    identical: !!same, attempted: same?.attempted === 1,
    equivalent: previous.some(q => group.has(q.question_id as QuestionId)),
    family: markers.some(m => m.family_key === alignment.exposureFamily),
    objectiveUnknown: markers.some(m => m.objective_key === objective && m.family_key === 'unknown'),
    globalUnknown: markers.some(m => m.objective_key === '*' && m.family_key === 'unknown'),
  };
}

export type AidSource = { session: string; request: string };

// Capture the exact earlier receipt inside the issue writer transaction. No clock
// comparisons, inferred assistance from a request, or post-hoc search on replay.
export function beforeCheck(e: Environment, alignment: Alignment) {
  const {db,index,owner,sessionId,now} = e;
  if (!db.isTransaction) throw Error('Missing issuance transaction');
  const prior = priorExposure(e,alignment);
  const recovering = db.prepare(`SELECT 1 FROM question_issues WHERE learner_id=? AND session_id=?
    AND state='issued' AND expires_at_ms>?`).get(owner.learnerId,sessionId,now);
  if (recovering) return { origin: unknown };
  // Only English-to-English sessions are in scope for these synthetic pairs.
  const seals = index.instruction()!.materials.map(m => assistancePin(index,m,alignment)).filter(Boolean);
  const row = seals.length ? db.prepare(`SELECT c.session_id,c.request_id FROM instruction_commands c
    JOIN learning_sessions s USING(learner_id,session_id)
    JOIN learning_sessions target ON target.learner_id=c.learner_id AND target.session_id=?
    WHERE s.requested_language='en' AND target.requested_language='en'
    AND c.learner_id=? AND s.curriculum_digest=? AND s.curriculum_package_id=?
    AND s.curriculum_content_version=? AND s.topic_id=? AND c.state='completed'
    AND c.delivery_class='unrestricted' AND json_extract(c.result_descriptor,'$.kind')='material'
    AND EXISTS(SELECT 1 FROM json_each(c.result_descriptor,'$.aidV1')
        WHERE value IN (SELECT value FROM json_each(?)))
    ORDER BY c.session_id,c.request_id LIMIT 1`)
    .get(sessionId,owner.learnerId,index.digest,index.packageId,index.contentVersion,alignment.scope.topicId,JSON.stringify(seals))
    : undefined;
  const origin = classifyOrigin({kind:'assessment',bindingVerified:true,ordered:true,
    assistance:row ? 'verified_before_issue' : 'unproven',prior});
  return { origin, source:row ? {session:String(row.session_id),request:String(row.request_id)} : undefined };
}

/** Recheck the immutable witness before committing an assisted attempt.
 * Ordinary issues and legacy checks have no such witness and stay unknown. */
export function verifyAssistedCommit(db: StudentDatabase, index: CurriculumIndex, learner: string,
  session: string, issue: string, question: QuestionId, sequence: number) {
  if (!db.isTransaction || !Number.isSafeInteger(sequence) || sequence < 1) throw Error('Invalid assessment order');
  const row = db.prepare(`SELECT c.origin_at_issue,c.definition_digest,q.assessment_definition_seal,
      q.objective_id,q.assessment_rule_version,src.result_descriptor,o.sequence,
      s.requested_language AS source_language,target.requested_language AS target_language,
      s.curriculum_digest,s.curriculum_content_version,s.curriculum_package_id,s.topic_id
    FROM instruction_checks c JOIN question_issues q USING(learner_id,session_id,issue_id)
    JOIN assessment_attempts a USING(learner_id,session_id,issue_id)
    JOIN assessment_attempt_order o ON o.attempt_id=a.attempt_id
    LEFT JOIN instruction_commands cmd ON cmd.learner_id=c.learner_id AND cmd.session_id=c.session_id
      AND cmd.request_id=c.issued_request AND cmd.kind='check' AND cmd.state='completed'
      AND cmd.delivery_class='exact_issue' AND json_extract(cmd.result_descriptor,'$.issueId')=c.issue_id
    LEFT JOIN instruction_commands src ON src.learner_id=c.learner_id AND src.state='completed'
      AND src.delivery_class='unrestricted'
      AND src.session_id=json_extract(cmd.result_descriptor,'$.source.session')
      AND src.request_id=json_extract(cmd.result_descriptor,'$.source.request')
    LEFT JOIN learning_sessions target ON target.session_id=c.session_id AND target.learner_id=c.learner_id
    LEFT JOIN learning_sessions s ON s.session_id=src.session_id AND s.learner_id=src.learner_id
    WHERE c.learner_id=? AND c.session_id=? AND c.issue_id=? AND q.question_id=?`)
    .get(learner,session,issue,question);
  if (row?.origin_at_issue !== 'known_assisted') return;
  const def = pinnedQuestion(index,question);
  const alignment = index.instruction()?.alignments.find(a => a.questionId === question);
  const locator = JSON.parse(String(row.result_descriptor));
  const m = index.instruction()?.materials.find(item => item.id === locator?.id);
  if (row.source_language !== 'en' || row.target_language !== 'en'
    || row.curriculum_digest !== index.digest || row.curriculum_package_id !== index.packageId
    || row.curriculum_content_version !== index.contentVersion || row.topic_id !== def.topicId
    || row.sequence !== sequence || !alignment || !m || locator?.kind !== 'material'
    || row.definition_digest !== contentSeal('question',def) || row.assessment_definition_seal !== row.definition_digest
    || row.objective_id !== m.scope.objectiveId || row.assessment_rule_version !== alignment.ruleVersion
    || !Array.isArray(locator.aidV1) || !locator.aidV1.includes(assistancePin(index,m,alignment))
    || locator.seal !== materialSeal(index,m)) {
    throw Error('Invalid assistance binding');
  }
}
