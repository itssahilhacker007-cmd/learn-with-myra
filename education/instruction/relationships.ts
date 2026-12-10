import type { AuthorizedLearnerContext } from '../storage/identity';
import type { StudentDatabase } from '../storage/sqlite';
import type { CurriculumIndex } from '../curriculum/index';
import type { ObjectiveId, ConceptId } from '../../shared/education/contracts.v1';
import { instructionalSession } from './scope';
import type { Material, Relation } from './types';
import { resourceStatus, type InstructionAuthorities } from './catalogs';

/** One hop only. Future callers must track whether a detour is already active. */
export function resolveRelations(db: StudentDatabase, owner: AuthorizedLearnerContext, index: CurriculumIndex,
  sessionId: string, objective: ObjectiveId, concept: ConceptId | undefined, kind: Relation['kind'], nowMs: number) {
  const session = instructionalSession(db, owner, index, sessionId, objective, nowMs);
  return (index.instruction()?.relations ?? []).filter(r => r.kind === kind && r.source.objectiveId === objective
    && r.source.conceptId === concept && r.source.topicId === session.topicId
    && (session.objectiveId === null || r.destination.objectiveId === session.objectiveId)).map(r => {
      const keys = new Set<string>(r.evidence);
      const languages = [...new Set(index.recordsFor('objective',r.destination.objectiveId)
        .filter(record => keys.has(record.recordKey)).map(record => record.language))];
      return { ...r, languages, trust: index.trust, digest: index.digest, contentVersion: index.contentVersion };
    });
}

/** Exact wording by admitted material identity. An alternate actual language requires explicit permission. */
export function resolveMaterial(db: StudentDatabase, owner: AuthorizedLearnerContext, index: CurriculumIndex,
  sessionId: string, objective: ObjectiveId, materialId: Material['id'], nowMs: number,
  allowAlternate = false, authorities: InstructionAuthorities = {}) {
  const session = instructionalSession(db, owner, index, sessionId, objective, nowMs);
  const m = index.instruction()?.materials.find(item => item.id === materialId && item.scope.objectiveId === objective);
  if (!m || (m.language !== session.requestedLanguage && !allowAlternate)) return null;
  const record = index.recordsFor('objective',objective).find(r => r.recordKey === m.record)!;
  const status = resourceStatus(index,m,authorities);
  return { materialId, purpose: m.purpose, text: record.text, requestedLanguage: session.requestedLanguage,
    actualLanguage: m.language, fallback: m.language !== session.requestedLanguage, trust: index.trust,
    recordKey: record.recordKey, sourceId: record.sourceId, recordVersion: record.recordVersion,
    digest: index.digest, exposure: m.exposure, resourceStatus: status,
    ...(status === 'catalog_validated' ? { resourceId: m.resource } : {}) };
}
