import type { ObjectiveId } from '../../shared/education/contracts.v1';
import type { Environment } from './commandRepo';
import { readObjectiveEvidenceSnapshot } from './evidence';
import { materialSeal, contentSeal } from './exposureRepo';
import { rotateExplanation, type ProjectedStep } from './guidance';
import { instructionalSession } from './scope';
import type { Material } from './types';

// Exact synthetic lamp-a alternative only. The English wording describes the
// model without naming the keyed option. A changed record, definition, material
// or package needs separate disclosure review, even if the tag still matches.
const safeAlternatives = new Set([
  '57c5db6ec1cc5daad85a89ad1f723d5ef4a5efaf4a61529a5f9ea42258ffaea1', // API fixture
  'b281a6cadfb22552eb9f5d836022176991e054f3b05ae145166668e80f124c77', // instruction fixture
]);
export const correctionPolicy = contentSeal('corrective-v1', [...safeAlternatives]);
type Exact = { issue: string; attempt: string; sequence: number };

function candidates(e: Environment, objective: ObjectiveId, exact?: Exact) {
  const { db, owner, index, sessionId, now } = e;
  if (index.trust !== 'synthetic') return [];
  const session = instructionalSession(db, owner, index, sessionId, objective, now);
  const preferred = session.requestedLanguage === 'mr' ? 'mr' : 'en';
  const { vector, scope } = readObjectiveEvidenceSnapshot(db, owner, index, sessionId, objective, now);
  const companion = index.instruction();
  if (!companion) return [];
  const ordered = companion.materials.filter(m => m.misconception && m.purpose === 'alternative_explanation'
    && m.scope.objectiveId === objective && m.scope.topicId === session.topicId)
    .sort((a,b) => Number(b.language === preferred) - Number(a.language === preferred)
      || (a.id < b.id ? -1 : a.id > b.id ? 1 : 0));
  return vector.flatMap(row => {
    if (!row.eligible || (exact && (row.issue !== exact.issue || row.session !== sessionId
      || row.attempt !== exact.attempt || row.sequence !== exact.sequence))) return [];
    return ordered.flatMap(material => {
      if (material.misconception?.questionId !== row.question || material.misconception.mappingId !== row.mapping
        || !companion.alignments.some(a => a.questionId === row.question && a.scope.objectiveId === objective
          && a.scope.topicId === session.topicId && a.languages.includes(material.language)
          && (!a.scope.conceptId || a.scope.conceptId === material.scope.conceptId))) return [];
      const seal = materialSeal(index, material);
      if (!safeAlternatives.has(seal)) return [];
      const proof = contentSeal('corrective-delivery-v1', [correctionPolicy, owner.learnerId, sessionId,
        session.requestedLanguage, scope, vector, row.attempt, seal]);
      return [{ material, proof }];
    });
  });
}

export function correction(e: Environment, objective: ObjectiveId, exact?: Exact, projected?: ProjectedStep) {
  const options = candidates(e, objective, exact);
  if (!options.length) return;
  const selected = rotateExplanation(e, options.map(o => o.material), e.index.instruction()!.materials, projected);
  return options.find(o => o.material === selected);
}

// Replay checks only continued eligibility. Do not rotate or select a replacement.
export function stillEligible(e: Environment, material: Material, proof?: string) {
  return !!proof && candidates(e, material.scope.objectiveId).some(o => o.material.id === material.id && o.proof === proof);
}
