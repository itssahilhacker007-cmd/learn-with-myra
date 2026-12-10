import type { ActivityId, AssetId, ConceptId, ObjectiveId, QuestionId, TopicId } from '../../shared/education/contracts.v1';
import type { RecordKey, RecordLanguage } from '../curriculum/types';

export interface InstructionScope {
  topicId: TopicId;
  objectiveId: ObjectiveId;
  conceptId?: ConceptId;
}
export interface Relation {
  id: `${string}:relation:${string}`;
  kind: 'supports' | 'prerequisite' | 'reinforces' | 'next';
  source: InstructionScope;
  destination: InstructionScope;
  returnObjectiveId?: ObjectiveId;
  evidence: RecordKey[];
}
export type MaterialPurpose = 'guide' | 'diagnostic' | 'clue' | 'detail' | 'guided_steps' |
  'example' | 'alternative_explanation' | 'reinforcement';
export type ExposureFamily = `${string}:exposure:${string}`;
export interface Material {
  id: `${string}:instruction:${string}`;
  scope: InstructionScope;
  purpose: MaterialPurpose;
  record: RecordKey;
  language: RecordLanguage;
  exposure: ExposureFamily[] | 'unknown';
  misconception?: { questionId: QuestionId; mappingId: string };
  resource?: AssetId | ActivityId;
}
export interface Alignment {
  questionId: QuestionId;
  scope: InstructionScope;
  equivalentGroup: `${string}:equivalent:${string}`;
  exposureFamily: ExposureFamily;
  difficulty: 1 | 2 | 3;
  ruleVersion: string;
  languages: RecordLanguage[];
}
export interface InstructionV1 {
  version: 1;
  relations: Relation[];
  materials: Material[];
  alignments: Alignment[];
}
