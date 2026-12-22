import { requireAuthorizedLearner, type AuthorizedLearnerContext } from '../storage/identity';
import { createHash } from 'node:crypto';
import type { CurriculumIndex } from '../curriculum/index';
import type { StudentDatabase } from '../storage/sqlite';
import type { QuestionId, ObjectiveId, AssetId, ActivityId, TopicId } from '../../shared/education/contracts.v1';
import type { Material } from './types';

function ordered(value: unknown): unknown {
  if (Array.isArray(value)) return value.map(ordered);
  if (value && typeof value === 'object') return Object.fromEntries(
    Object.entries(value).sort(([a], [b]) => a < b ? -1 : a > b ? 1 : 0).map(([k,v]) => [k,ordered(v)]));
  return value;
}

/** Canonical complete admitted data, never a caller-supplied digest assertion. */
export function contentSeal(domain: string, value: unknown): string {
  return createHash('sha256').update(JSON.stringify(['myra-instruction-v1',domain,ordered(value)])).digest('hex');
}
export function pinnedQuestion(index: CurriculumIndex, id: QuestionId) {
  const definition = index.instructionalCatalogs()?.assessment?.get(id);
  if (!definition) throw Error('Instruction question authority unavailable');
  return definition;
}
export function materialSeal(index: CurriculumIndex, material: Material): string {
  const authorities = index.instructionalCatalogs();
  const record = index.recordsFor('objective',material.scope.objectiveId).find(r => r.recordKey === material.record);
  if (!record || !authorities) throw Error('Instructional material unavailable');
  let resource: unknown = null;
  if (material.resource?.includes(':asset:') && authorities.assets) {
    const asset = authorities.assets.get(material.resource as AssetId);
    resource = [asset, asset.staticFallbackAssetId ? authorities.assets.get(asset.staticFallbackAssetId) : null];
  } else if (material.resource?.includes(':activity:') && authorities.activities) {
    const activity = authorities.activities.get(material.resource as ActivityId);
    resource = [activity, activity.questionIds.map(q => authorities.activities!.question(q))];
  }
  return contentSeal('material',[index.digest,material,record,resource,
    material.misconception ? pinnedQuestion(index,material.misconception.questionId) : null]);
}

export function recordExposure(db: StudentDatabase, learner: string, objective: string | null,
  digest: string, families: readonly string[] | 'unknown', now: number): void {
  if (!db.isTransaction) throw Error('Exposure needs disclosure transaction');
  const scope = [learner, objective ?? '*', objective ? digest : '*'];
  const exists = db.prepare('SELECT 1 FROM instruction_exposures WHERE learner_id=? AND objective_key=? AND digest_key=? AND family_key=?');
  const insert = db.prepare('INSERT INTO instruction_exposures VALUES (?,?,?,?,?)');
  // Unknown provenance never cancels a later positive disclosure for practice ranking.
  for (const family of (!objective || families === 'unknown' ? ['unknown'] : families)) {
    if (exists.get(...scope,family)) continue;
    const count = db.prepare(`SELECT count(*) AS n FROM instruction_exposures
      WHERE learner_id=? AND objective_key=? AND digest_key=? AND family_key<>'unknown'`).get(...scope)!.n;
    if (Number(count)>=128 || family==='unknown') {
      if (!exists.get(...scope,'unknown')) insert.run(...scope,'unknown',now);
      return;
    }
    insert.run(...scope,family,now);
  }
}
export function recordQuestionExposure(db: StudentDatabase, index: CurriculumIndex, learner: string,
  objective: ObjectiveId, question: QuestionId, now: number) {
  const alignment = index.instruction()?.alignments.find(a => a.questionId===question && a.scope.objectiveId===objective);
  recordExposure(db,learner,objective,index.digest,alignment ? [alignment.exposureFamily] : 'unknown',now);
}

/** For backend-authorized resources without a reviewed solution disclosure.
 * Use inside the resource transaction. No caller-provided aid or origin labels. */
export function recordUnclassifiedResource(db: StudentDatabase, owner: AuthorizedLearnerContext,
  index: CurriculumIndex, now: number, scope?: { topic: TopicId; objective: ObjectiveId }) {
  const learner = requireAuthorizedLearner(db,owner);
  if (scope && !index.objectivesFor(scope.topic).some(o => o.objectiveId === scope.objective)) {
    throw Error('Invalid resource objective');
  }
  recordExposure(db,learner,scope?.objective ?? null,index.digest,'unknown',now);
}
