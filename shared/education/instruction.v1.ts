import type { ActivityId, AssetId, ClientRequestId, GetQuestionResponse, Language,
  ObjectiveId, SessionId, TeachingResponse } from './contracts.v1';

export type StepId = `step:${string}`;
export type InstructionCommand =
  | { kind: 'start'; objectiveId: ObjectiveId }
  | { kind: 'reply' | 'doubt'; text: string }
  | { kind: 'help' | 'explain' | 'continue' | 'check' | 'return' | 'finish' };

export interface PostInstructionRequest {
  clientRequestId: ClientRequestId;
  expectedRevision: number;
  expectedStepId: StepId | null;
  command: InstructionCommand;
}

export type InstructionControl = InstructionCommand['kind'];
export type InstructionResource = { kind: 'asset'; assetId: AssetId } | { kind: 'activity'; activityId: ActivityId };
export type InstructionDisplay =
  | { kind: 'uninitialized' }
  | { kind: 'material'; purpose: 'guide' | 'diagnostic' | 'clue' | 'detail' | 'guided_steps'
      | 'example' | 'alternative_explanation' | 'reinforcement';
      text: string; requestedLanguage: Language; actualLanguage: 'en' | 'mr';
      fallback: boolean; trust: 'synthetic' | 'verified' }
  | { kind: 'teaching'; response: TeachingResponse }
  | { kind: 'assessment'; question: GetQuestionResponse }
  | { kind: 'notice'; reason: 'assessment_recorded' | 'protected_hold' | 'result_expired'
      | 'content_unavailable' | 'resource_unavailable' | 'issue_expired' }
  | { kind: 'complete' };

export interface InstructionView {
  schemaVersion: 1;
  sessionId: SessionId;
  revision: number;
  stepId: StepId | null;
  targetObjectiveId: ObjectiveId | null;
  progressRevision: number;
  display: InstructionDisplay;
  controls: InstructionControl[];
  resources: InstructionResource[];
}

export type GetInstructionResponse = InstructionView;
export type PostInstructionResponse = InstructionView;
