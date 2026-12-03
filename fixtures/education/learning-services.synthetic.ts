import { readFileSync } from 'node:fs';
import { mkdtemp, mkdir, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import type { CompleteActivityRequest, StudentAnswer, SubmitAnswerRequest } from '../../shared/education/contracts.v1';
import { ActivityCatalog } from '../../education/storage/activityRepo';
import { QuestionCatalog } from '../../education/storage/questionRepo';
import { CurriculumIndex } from '../../education/curriculum/index';
import { loadSyntheticPackage } from '../../education/curriculum/ingest';
import { SyntheticIdentityResolver, type AuthorizedLearnerContext } from '../../education/storage/identity';
import { createSyntheticLearner } from '../../education/storage/learnerRepo';
import { createLearningSession } from '../../education/storage/sessionRepo';
import { openStudentDatabase, type StudentDatabase } from '../../education/storage/sqlite';
import { SYNTHETIC_LEARNERS, SYNTHETIC_STORAGE_SECRET, syntheticCurriculumIndex } from './storage.synthetic';

/** Fictional development policy material only; never a real student identity or answer key. */
export const SYNTHETIC_LEDGER = {
  secret: new TextEncoder().encode('fictional-idempotency-hmac-key-32bytes-minimum!'),
  retryWindowMs: 60_000,
  leaseMs: 5_000,
  maxResponseBytes: 32_768,
} as const;
export const REQUEST_IDS = {
  first: '4cbfc27f-6a5a-4dc2-a9b1-86dc64c22ed9',
  second: '7d0b7ee8-5c8b-4a14-8102-a0f7b7b06493',
  third: '9486e4f1-7fce-4a66-815c-6de1068c0ab2',
} as const;

export const CHOICE_ANSWER: StudentAnswer = { kind: 'choice', optionId: 'marked-side' };
export const TEXT_ANSWER: StudentAnswer = { kind: 'text', text: 'fictional observation' };
export const ARRANGEMENT_ANSWER: StudentAnswer = { kind: 'arrangement', itemIds: ['card-a', 'card-b'] };
export const ANSWER_REQUEST: Omit<SubmitAnswerRequest, 'questionIssueId'> = {
  questionId: 'demo:question:lamp-choice', answer: CHOICE_ANSWER, clientRequestId: REQUEST_IDS.first,
};
export const ACTIVITY_REQUEST: CompleteActivityRequest = {
  clientRequestId: REQUEST_IDS.second, completion: 'complete',
  responses: [{ questionId: 'demo:question:lamp-choice', answer: CHOICE_ANSWER }],
};

export function syntheticQuestionCatalog(index = syntheticCurriculumIndex()): QuestionCatalog {
  return new QuestionCatalog(index, [
    { subjectId: 'demo:subject:science', assessmentRuleVersion: 'synthetic-1',
      delivery: { questionId: 'demo:question:lamp-choice', objectiveId: 'demo:objective:describe-light',
        prompt: 'Which mark faces the fixed lamp in this fictional model?', answerKind: 'choice',
        options: [{ optionId: 'marked-side', label: 'The facing mark' },
          { optionId: 'far-side', label: 'The far mark' }] } },
    { subjectId: 'demo:subject:science', assessmentRuleVersion: 'synthetic-1',
      delivery: { questionId: 'demo:question:lamp-text', objectiveId: 'demo:objective:describe-light',
        prompt: 'Describe one fictional model observation.', answerKind: 'text' } },
    { subjectId: 'demo:subject:history', assessmentRuleVersion: 'synthetic-1',
      delivery: { questionId: 'demo:question:card-order', objectiveId: 'demo:objective:order-cards',
        prompt: 'Order the fictional cards using the clue.', answerKind: 'arrangement',
        arrangementItems: [{ itemId: 'card-a', label: 'Card A' }, { itemId: 'card-b', label: 'Card B' }] } },
  ]);
}

export function syntheticActivityCatalog(index = syntheticCurriculumIndex()): ActivityCatalog {
  return new ActivityCatalog(index, [{ subjectId: 'demo:subject:science', activityRuleVersion: 'synthetic-1',
    game: { schemaVersion: 1, gameId: 'demo:game:lamp-marks', activityId: 'demo:activity:lamp-marks',
      renderer: '2d', objectiveIds: ['demo:objective:describe-light'], answerKinds: ['choice'],
      serverRuleId: 'synthetic-rule-only' },
    questions: [{ questionId: 'demo:question:lamp-choice', objectiveId: 'demo:objective:describe-light',
      prompt: 'Which mark faces the fixed lamp in this fictional model?', answerKind: 'choice',
      options: [{ optionId: 'marked-side', label: 'The facing mark' },
        { optionId: 'far-side', label: 'The far mark' }] }],
  }], 'synthetic-test-public-only');
}

export function alternateSyntheticIndex(): CurriculumIndex {
  const raw = readFileSync(new URL('./curriculum.v1.synthetic.json', import.meta.url), 'utf8');
  const parsed = JSON.parse(raw) as Record<string, unknown>;
  parsed.contentVersion = '1.0.1';
  return new CurriculumIndex(loadSyntheticPackage(JSON.stringify(parsed)));
}

export interface SyntheticLearningFixture {
  db: StudentDatabase;
  dir: string;
  index: CurriculumIndex;
  learners: Array<{ context: AuthorizedLearnerContext; learnerId: string; sessionId: string;
    topicWideSessionId: string; bindingKey: string }>;
}

/** Isolated test database; cleanup is limited to its generated OS temp root. */
export async function withSyntheticLearningDatabase(work: (fixture: SyntheticLearningFixture) => void | Promise<void>): Promise<void> {
  const root = await mkdtemp(path.join(tmpdir(), 'myra-learning-test-'));
  const dir = path.join(root, 'Learn with MYRA Student');
  await mkdir(dir);
  const db = openStudentDatabase({ studentDataDir: dir });
  try {
    const index = syntheticCurriculumIndex();
    const learners = SYNTHETIC_LEARNERS.map((item) => {
      const binding = { bindingKey: item.bindingKey, secret: SYNTHETIC_STORAGE_SECRET };
      const created = createSyntheticLearner(db, item.preferredLanguage, binding, 1_000);
      const context = new SyntheticIdentityResolver(db, binding).resolve();
      const session = createLearningSession(db, context, index, item.session, 1_000, 20_000);
      const topicWide = createLearningSession(db, context, index,
        { subjectId: item.session.subjectId, chapterId: item.session.chapterId,
          topicId: item.session.topicId, requestedLanguage: item.session.requestedLanguage }, 1_000, 20_000);
      return { context, learnerId: created.learnerId, sessionId: session.sessionId,
        topicWideSessionId: topicWide.sessionId, bindingKey: item.bindingKey };
    });
    await work({ db, dir, index, learners });
  } finally {
    db.close();
    if (path.resolve(path.dirname(root)) !== path.resolve(tmpdir())
      || !path.basename(root).startsWith('myra-learning-test-')) throw new Error('Unsafe fixture cleanup target');
    await rm(root, { recursive: true, force: true });
  }
}
