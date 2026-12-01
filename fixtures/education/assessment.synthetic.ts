import type { QuestionDelivery } from '../../shared/education/contracts.v1';
import { AssessmentCatalog } from '../../education/assessment/catalog';
import type { AssessmentDefinition } from '../../education/assessment/types';
import type { CurriculumIndex } from '../../education/curriculum/index';
import { syntheticCurriculumIndex } from './storage.synthetic';

const science = { subjectId: 'demo:subject:science' as const,
  chapterId: 'demo:chapter:lamp-globe' as const, topicId: 'demo:topic:lamp-globe-model' as const,
  objectiveId: 'demo:objective:describe-light' as const };
const history = { subjectId: 'demo:subject:history' as const,
  chapterId: 'demo:chapter:event-cards' as const, topicId: 'demo:topic:event-cards-order' as const,
  objectiveId: 'demo:objective:order-cards' as const };
const feedback = {
  correct: { en: 'Good work. Your answer fits this model.', mr: 'छान. तुमचे उत्तर या नमुन्याशी जुळते.' },
  incorrect: { en: 'Try the model again, one step at a time.', mr: 'नमुना पुन्हा एकेक पायरीने पाहा.' },
  uncertain: { en: 'Please explain your idea another way.', mr: 'कृपया तुमचा विचार दुसऱ्या प्रकारे सांगा.' },
  invalid: { en: 'Please choose or write a valid answer.', mr: 'कृपया योग्य स्वरूपात उत्तर द्या.' },
} as const;
const hints = [
  { level: 1 as const, text: { en: 'Look at the model before choosing.', mr: 'उत्तर देण्यापूर्वी नमुना पाहा.' } },
  { level: 2 as const, text: { en: 'Notice which part is facing the fixed lamp.', mr: 'स्थिर दिव्याकडे कोणता भाग आहे ते पाहा.' } },
  { level: 3 as const, text: { en: 'Point to one side, then describe what it faces.',
    mr: 'एक बाजू दाखवा, मग ती कशाकडे आहे ते सांगा.' } },
];

function choice(questionId: `demo:question:${string}`, promptEn: string, promptMr: string,
  correctOptionId: string): AssessmentDefinition {
  const options = [{ optionId: 'marked-side', label: 'Marked side' },
    { optionId: 'far-side', label: 'Other side' }];
  const mrOptions = [{ optionId: 'marked-side', label: 'चिन्हांकित बाजू' },
    { optionId: 'far-side', label: 'दुसरी बाजू' }];
  return { schemaVersion: 1, questionId, ...science, curriculum: {} as AssessmentDefinition['curriculum'],
    ruleVersion: 'synthetic-assessment-1', reviewStatus: 'synthetic', publicationStatus: 'synthetic_only',
    availableLanguages: ['en', 'mr'], publicByLanguage: {
      en: { questionId, objectiveId: science.objectiveId, prompt: promptEn, answerKind: 'choice', options },
      mr: { questionId, objectiveId: science.objectiveId, prompt: promptMr, answerKind: 'choice', options: mrOptions },
    }, protectedAnswer: { kind: 'choice', correctOptionId }, feedback, hints,
    misconceptions: [{ id: 'synthetic-facing-side-confusion', objectiveId: science.objectiveId,
      ruleVersion: 'synthetic-assessment-1', answer: { kind: 'choice', optionId: 'far-side' },
      feedback: { en: 'Check which side faces the lamp in this model.',
        mr: 'या नमुन्यात दिव्याकडे कोणती बाजू आहे ते पाहा.' } }],
  };
}

export function syntheticAssessmentDefinitions(index: CurriculumIndex = syntheticCurriculumIndex()): AssessmentDefinition[] {
  const curriculum = { packageId: index.packageId, contentVersion: index.contentVersion,
    digest: index.digest, publicationId: index.publicationId };
  const choices = [
    choice('demo:question:lamp-a', 'Which side faces the fixed lamp?', 'स्थिर दिव्याकडे कोणती बाजू आहे?', 'marked-side'),
    choice('demo:question:lamp-b', 'Which side is marked in the model?', 'नमुन्यात कोणती बाजू चिन्हांकित आहे?', 'marked-side'),
    choice('demo:question:lamp-c', 'Point to the marked side. Which option names it?',
      'चिन्हांकित बाजू दाखवा. कोणता पर्याय ती सांगतो?', 'marked-side'),
  ];
  const textId = 'demo:question:lamp-text' as const;
  const text: AssessmentDefinition = { schemaVersion: 1, questionId: textId, ...science, curriculum,
    ruleVersion: 'synthetic-assessment-1', reviewStatus: 'synthetic', publicationStatus: 'synthetic_only', availableLanguages: ['en', 'mr'],
    publicByLanguage: {
      en: { questionId: textId, objectiveId: science.objectiveId,
        prompt: 'Name the side facing the fixed lamp.', answerKind: 'text' },
      mr: { questionId: textId, objectiveId: science.objectiveId,
        prompt: 'स्थिर दिव्याकडे असलेल्या बाजूचे नाव सांगा.', answerKind: 'text' },
    }, protectedAnswer: { kind: 'text', acceptedVariants: {
      en: ['marked side', 'the marked side'], mr: ['चिन्हांकित बाजू'],
    } }, feedback, hints,
    misconceptions: [{ id: 'synthetic-facing-side-confusion', objectiveId: science.objectiveId,
      ruleVersion: 'synthetic-assessment-1', answer: { kind: 'text', text: 'far side' },
      feedback: { en: 'Check which side faces the lamp in this model.',
        mr: 'या नमुन्यात दिव्याकडे कोणती बाजू आहे ते पाहा.' } }],
  };
  const orderId = 'demo:question:lamp-order' as const;
  const orderItems = [{ itemId: 'look', label: 'Look at the model' },
    { itemId: 'name', label: 'Name the facing side' }];
  const orderMr = [{ itemId: 'look', label: 'नमुना पाहा' },
    { itemId: 'name', label: 'समोरील बाजूचे नाव सांगा' }];
  const order: AssessmentDefinition = { schemaVersion: 1, questionId: orderId, ...science, curriculum,
    ruleVersion: 'synthetic-assessment-1', reviewStatus: 'synthetic', publicationStatus: 'synthetic_only', availableLanguages: ['en', 'mr'],
    publicByLanguage: {
      en: { questionId: orderId, objectiveId: science.objectiveId,
        prompt: 'Put the two model steps in order.', answerKind: 'arrangement', arrangementItems: orderItems },
      mr: { questionId: orderId, objectiveId: science.objectiveId,
        prompt: 'नमुन्याच्या दोन पायऱ्या क्रमाने लावा.', answerKind: 'arrangement', arrangementItems: orderMr },
    }, protectedAnswer: { kind: 'arrangement', acceptedOrders: [['look', 'name']] }, feedback, hints,
  };
  const historyId = 'demo:question:cards-order' as const;
  const historyItems = [{ itemId: 'before', label: 'Earlier card' }, { itemId: 'after', label: 'Later card' }];
  const historyQuestion: AssessmentDefinition = { schemaVersion: 1, questionId: historyId, ...history, curriculum,
    ruleVersion: 'synthetic-assessment-1', reviewStatus: 'synthetic', publicationStatus: 'synthetic_only', availableLanguages: ['en', 'mr'],
    publicByLanguage: {
      en: { questionId: historyId, objectiveId: history.objectiveId,
        prompt: 'Order the fictional event cards.', answerKind: 'arrangement', arrangementItems: historyItems },
      mr: { questionId: historyId, objectiveId: history.objectiveId,
        prompt: 'काल्पनिक घटना कार्डे क्रमाने लावा.', answerKind: 'arrangement',
        arrangementItems: [{ itemId: 'before', label: 'आधीचे कार्ड' },
          { itemId: 'after', label: 'नंतरचे कार्ड' }] },
    }, protectedAnswer: { kind: 'arrangement', acceptedOrders: [['before', 'after']] }, feedback, hints,
    misconceptions: [{ id: 'synthetic-chronology-confusion', objectiveId: history.objectiveId,
      ruleVersion: 'synthetic-assessment-1', answer: { kind: 'arrangement', itemIds: ['after', 'before'] },
      feedback: { en: 'Look at which fictional card comes earlier.',
        mr: 'कोणते काल्पनिक कार्ड आधी येते ते पाहा.' } }],
  };
  return [...choices.map((item) => ({ ...item, curriculum })), text, order, historyQuestion];
}

export function syntheticAssessmentCatalog(index: CurriculumIndex = syntheticCurriculumIndex()): AssessmentCatalog {
  return AssessmentCatalog.synthetic(index, syntheticAssessmentDefinitions(index));
}

export const SYNTHETIC_MASTERY_QUESTION_IDS = [
  'demo:question:lamp-a', 'demo:question:lamp-b', 'demo:question:lamp-c',
  'demo:question:lamp-text', 'demo:question:lamp-order',
] as const;

export function publicFixtureQuestion(index: CurriculumIndex, questionId: typeof SYNTHETIC_MASTERY_QUESTION_IDS[number]):
  QuestionDelivery {
  return syntheticAssessmentCatalog(index).publicQuestion(questionId, 'en');
}
