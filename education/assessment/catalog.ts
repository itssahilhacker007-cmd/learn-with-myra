import type { Language, QuestionDelivery, QuestionId } from '../../shared/education/contracts.v1';
import { CurriculumIndex } from '../curriculum/index';
import { QuestionCatalog, validAnswerForQuestion, validQuestionDelivery } from '../storage/questionRepo';
import { normalizeAnswerText, safeTextValue } from './normalize';
import type { AssessmentDefinition, AssessmentLanguage, AssessmentScope, LocalizedText } from './types';

export class AssessmentCatalogError extends Error {
  constructor(readonly code: 'INVALID_DEFINITION' | 'QUESTION_NOT_FOUND' | 'LANGUAGE_UNAVAILABLE') { super(code); }
}

function fail(): never { throw new AssessmentCatalogError('INVALID_DEFINITION'); }
function onlyKeys(value: object, allowed: readonly string[]): boolean {
  return Object.keys(value).every((key) => allowed.includes(key));
}
function textMap(value: LocalizedText | undefined, languages: readonly AssessmentLanguage[]): boolean {
  if (!value || typeof value !== 'object' || Array.isArray(value)
    || Object.getPrototypeOf(value) !== Object.prototype || !onlyKeys(value, ['en', 'mr'])) return false;
  const entries = Object.entries(value);
  return entries.length > 0 && entries.every(([, text]) => safeTextValue(text) && text.length <= 500)
    && languages.some((language) => Object.hasOwn(value, language));
}
function sameIds(a: QuestionDelivery, b: QuestionDelivery): boolean {
  if (a.questionId !== b.questionId || a.objectiveId !== b.objectiveId || a.answerKind !== b.answerKind) return false;
  if (a.answerKind === 'choice' && b.answerKind === 'choice') {
    return a.options.map((item) => item.optionId).join('\0') === b.options.map((item) => item.optionId).join('\0');
  }
  if (a.answerKind === 'arrangement' && b.answerKind === 'arrangement') {
    return a.arrangementItems.map((item) => item.itemId).join('\0')
      === b.arrangementItems.map((item) => item.itemId).join('\0');
  }
  return true;
}

function leaksLiteralAnswer(definition: AssessmentDefinition): boolean {
  const wording = [
    ...Object.values(definition.feedback).flatMap((item) => Object.values(item)),
    ...(definition.hints ?? []).flatMap((item) => Object.values(item.text)),
    ...(definition.misconceptions ?? []).flatMap((item) => Object.values(item.feedback)),
  ].filter((item): item is string => typeof item === 'string').map(normalizeAnswerText);
  const answer = definition.protectedAnswer;
  const secrets = answer.kind === 'choice' ? [answer.correctOptionId]
    : answer.kind === 'text' ? Object.values(answer.acceptedVariants).flat()
      : answer.acceptedOrders.map((order) => order.join(' '));
  return secrets.some((secret) => typeof secret === 'string' && normalizeAnswerText(secret).length >= 4
    && wording.some((item) => item.includes(normalizeAnswerText(secret))));
}
function misconceptionPatternKey(answer: { kind: string; optionId?: string; text?: string; itemIds?: string[] }): string {
  return answer.kind === 'choice' ? `choice:${answer.optionId}`
    : answer.kind === 'text' ? `text:${normalizeAnswerText(answer.text ?? '')}`
      : `arrangement:${(answer.itemIds ?? []).join('\0')}`;
}
function isAcceptedMisconception(definition: AssessmentDefinition,
  mapping: NonNullable<AssessmentDefinition['misconceptions']>[number]): boolean {
  const accepted = definition.protectedAnswer;
  if (mapping.answer.kind === 'choice' && accepted.kind === 'choice') {
    return mapping.answer.optionId === accepted.correctOptionId;
  }
  if (mapping.answer.kind === 'text' && accepted.kind === 'text') {
    return Object.values(accepted.acceptedVariants).flat().some((variant) => typeof variant === 'string'
      && normalizeAnswerText(variant) === normalizeAnswerText(mapping.answer.kind === 'text' ? mapping.answer.text : ''));
  }
  return mapping.answer.kind === 'arrangement' && accepted.kind === 'arrangement'
    && accepted.acceptedOrders.some((order) => order.join('\0')
      === (mapping.answer.kind === 'arrangement' ? mapping.answer.itemIds.join('\0') : ''));
}

function validate(index: CurriculumIndex, definition: AssessmentDefinition): void {
  if (!definition || !onlyKeys(definition, ['schemaVersion', 'questionId', 'subjectId', 'chapterId',
    'topicId', 'objectiveId', 'curriculum', 'ruleVersion', 'reviewStatus', 'publicationStatus',
    'availableLanguages', 'publicByLanguage', 'protectedAnswer', 'misconceptions', 'feedback', 'hints'])
    || definition.schemaVersion !== 1 || definition.reviewStatus !== 'synthetic'
    || definition.publicationStatus !== 'synthetic_only'
    || index.trust !== 'synthetic' || !definition.curriculum
    || !onlyKeys(definition.curriculum, ['packageId', 'contentVersion', 'digest', 'publicationId'])
    || definition.curriculum.packageId !== index.packageId
    || definition.curriculum.contentVersion !== index.contentVersion
    || definition.curriculum.digest !== index.digest
    || definition.curriculum.publicationId !== index.publicationId
    || !/^[A-Za-z0-9._-]{1,64}$/.test(definition.ruleVersion)
    || !Array.isArray(definition.availableLanguages)
    || definition.availableLanguages.length < 1 || definition.availableLanguages.length > 2
    || new Set(definition.availableLanguages).size !== definition.availableLanguages.length
    || definition.availableLanguages.some((item) => item !== 'en' && item !== 'mr')
    || !definition.publicByLanguage || !onlyKeys(definition.publicByLanguage, ['en', 'mr'])
    || !definition.protectedAnswer || !onlyKeys(definition.protectedAnswer,
      definition.protectedAnswer.kind === 'choice' ? ['kind', 'correctOptionId']
        : definition.protectedAnswer.kind === 'text' ? ['kind', 'acceptedVariants']
          : ['kind', 'acceptedOrders'])) fail();
  try {
    index.scope({ subjectId: definition.subjectId, chapterId: definition.chapterId,
      topicId: definition.topicId, objectiveId: definition.objectiveId });
  } catch { fail(); }
  if (Object.keys(definition.publicByLanguage).length !== definition.availableLanguages.length) fail();
  const deliveries = definition.availableLanguages.map((language) => definition.publicByLanguage[language]);
  if (deliveries.some((item) => !validQuestionDelivery(item)
    || item.questionId !== definition.questionId || item.objectiveId !== definition.objectiveId)) fail();
  const first = deliveries[0]!;
  if (deliveries.some((item) => !sameIds(first, item!))) fail();
  const answer = definition.protectedAnswer;
  if (answer.kind !== first.answerKind) fail();
  if (answer.kind === 'choice' && first.answerKind === 'choice') {
    if (!first.options.some((item) => item.optionId === answer.correctOptionId)) fail();
  } else if (answer.kind === 'arrangement' && first.answerKind === 'arrangement') {
    if (!Array.isArray(answer.acceptedOrders) || answer.acceptedOrders.length < 1 || answer.acceptedOrders.length > 5
      || answer.acceptedOrders.some((order) => !Array.isArray(order)
        || order.length !== first.arrangementItems.length || new Set(order).size !== order.length
        || order.some((id) => !first.arrangementItems.some((item) => item.itemId === id)))) fail();
  } else if (answer.kind === 'text') {
    const variants = Object.entries(answer.acceptedVariants ?? {});
    if (variants.length < 1 || variants.some(([language, values]) =>
      (language !== 'en' && language !== 'mr') || !Array.isArray(values) || values.length < 1
      || values.length > 20 || values.some((value) => !safeTextValue(value)
        || !normalizeAnswerText(value)))) fail();
  } else fail();
  if (!definition.feedback || !onlyKeys(definition.feedback, ['correct', 'incorrect', 'uncertain', 'invalid'])
    || !(['correct', 'incorrect', 'uncertain', 'invalid'] as const)
    .every((key) => textMap(definition.feedback[key], definition.availableLanguages))) fail();
  if (definition.hints !== undefined && (!Array.isArray(definition.hints)
    || definition.hints.length > 3 || new Set(definition.hints.map((item) => item.level)).size !== definition.hints.length
    || definition.hints.some((item) => !onlyKeys(item, ['level', 'text'])
      || ![1, 2, 3].includes(item.level)
      || !textMap(item.text, definition.availableLanguages)))) fail();
  if (definition.misconceptions !== undefined && (!Array.isArray(definition.misconceptions)
    || definition.misconceptions.length > 20 || new Set(definition.misconceptions.map((item) => item.id)).size
      !== definition.misconceptions.length
    || new Set(definition.misconceptions.map((item) => misconceptionPatternKey(item.answer))).size
      !== definition.misconceptions.length || definition.misconceptions.some((item) =>
      !onlyKeys(item, ['id', 'objectiveId', 'ruleVersion', 'answer', 'feedback'])
      || !/^[A-Za-z0-9._-]{1,64}$/.test(item.id) || item.objectiveId !== definition.objectiveId
      || item.ruleVersion !== definition.ruleVersion || item.answer.kind !== answer.kind
      || !onlyKeys(item.answer, item.answer.kind === 'choice' ? ['kind', 'optionId']
        : item.answer.kind === 'text' ? ['kind', 'text'] : ['kind', 'itemIds'])
      || !validAnswerForQuestion(first, item.answer)
      || isAcceptedMisconception(definition, item)
      || !textMap(item.feedback, definition.availableLanguages)))) fail();
  if (leaksLiteralAnswer(definition)) fail();
}

/** Accepts synthetic definitions only; a changed review flag cannot publish production questions. */
export class AssessmentCatalog {
  readonly #entries: Map<QuestionId, AssessmentDefinition>;
  private constructor(readonly index: CurriculumIndex, definitions: readonly AssessmentDefinition[]) {
    this.#entries = new Map();
    for (const raw of definitions) {
      let definition: AssessmentDefinition;
      try { definition = structuredClone(raw); } catch { fail(); }
      validate(index, definition);
      if (this.#entries.has(definition.questionId)) fail();
      this.#entries.set(definition.questionId, definition);
    }
    if (this.#entries.size === 0 || this.#entries.size > 100) fail();
  }
  static synthetic(index: CurriculumIndex, definitions: readonly AssessmentDefinition[]): AssessmentCatalog {
    return new AssessmentCatalog(index, definitions);
  }
  get(questionId: QuestionId): AssessmentDefinition {
    const value = this.#entries.get(questionId);
    if (!value) throw new AssessmentCatalogError('QUESTION_NOT_FOUND');
    return structuredClone(value);
  }
  scope(definition: AssessmentDefinition, requestedLanguage: Language): AssessmentScope {
    if (!['en', 'mr', 'mixed'].includes(requestedLanguage)) {
      throw new AssessmentCatalogError('LANGUAGE_UNAVAILABLE');
    }
    const selectedLanguage: AssessmentLanguage | undefined = requestedLanguage === 'mr'
      ? (definition.availableLanguages.includes('mr') ? 'mr' : 'en')
      : (definition.availableLanguages.includes('en') ? 'en' : 'mr');
    if (!selectedLanguage || !definition.availableLanguages.includes(selectedLanguage)) {
      throw new AssessmentCatalogError('LANGUAGE_UNAVAILABLE');
    }
    return { requestedLanguage, selectedLanguage,
      languageFallback: requestedLanguage !== selectedLanguage };
  }
  publicQuestion(questionId: QuestionId, requestedLanguage: Language): QuestionDelivery {
    const definition = this.get(questionId);
    const selected = this.scope(definition, requestedLanguage).selectedLanguage;
    return structuredClone(definition.publicByLanguage[selected]!);
  }
  questionCatalog(requestedLanguage: Language): QuestionCatalog {
    const catalog = new QuestionCatalog(this.index, Array.from(this.#entries.values(), (definition) => ({
      subjectId: definition.subjectId, assessmentRuleVersion: definition.ruleVersion,
      delivery: this.publicQuestion(definition.questionId, requestedLanguage),
    })));
    sources.set(catalog, AssessmentCatalog.prototype.get.bind(this));
    return catalog;
  }
}

// Only catalogs built from validated private definitions carry issuer authority.
const sources = new WeakMap<QuestionCatalog, AssessmentCatalog['get']>();
export function issuanceDefinition(catalog: QuestionCatalog, id: QuestionId) {
  return sources.get(catalog)?.(id);
}
