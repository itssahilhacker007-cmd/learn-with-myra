import { readFileSync } from 'node:fs';
import { CurriculumIndex } from '../../education/curriculum/index';
import { loadSyntheticPackage } from '../../education/curriculum/ingest';
import type { SessionCreation } from '../../education/storage/sessionRepo';

/** Fictional development bindings only. These strings are not learner credentials. */
export const SYNTHETIC_STORAGE_SECRET = new TextEncoder().encode('fictional-storage-test-secret-32bytes!');
export const SYNTHETIC_LEARNERS: ReadonlyArray<{
  bindingKey: string; preferredLanguage: 'en' | 'mr'; session: SessionCreation;
  objectiveId: string; progressState: 'in_progress' | 'practiced';
}> = [
  { bindingKey: 'fictional-learner-one', preferredLanguage: 'en',
    session: { subjectId: 'demo:subject:science', chapterId: 'demo:chapter:lamp-globe',
      topicId: 'demo:topic:lamp-globe-model', objectiveId: 'demo:objective:describe-light', requestedLanguage: 'en' },
    objectiveId: 'demo:objective:describe-light', progressState: 'in_progress' },
  { bindingKey: 'fictional-learner-two', preferredLanguage: 'mr',
    session: { subjectId: 'demo:subject:history', chapterId: 'demo:chapter:event-cards',
      topicId: 'demo:topic:event-cards-order', objectiveId: 'demo:objective:order-cards', requestedLanguage: 'mr' },
    objectiveId: 'demo:objective:order-cards', progressState: 'practiced' },
];

export function syntheticCurriculumIndex(): CurriculumIndex {
  const raw = readFileSync(new URL('./curriculum.v1.synthetic.json', import.meta.url), 'utf8');
  return new CurriculumIndex(loadSyntheticPackage(raw));
}
