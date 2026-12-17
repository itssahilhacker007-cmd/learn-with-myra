import type { ClassroomOperation } from '../classroom/teachingState';

// Only a visible, current Classroom supplies an operation. No retained presentation state.
export function characterState(operation?: ClassroomOperation) {
  if (!operation) return 'hidden';
  if (operation.status === 'assessment') return 'protected';
  if (operation.status === 'unavailable') return 'unavailable';
  if (operation.status === 'pending' || (operation.status === 'message' && operation.outcome === 'pending')) {
    return 'preparing';
  }
  return 'neutral';
}

export type CharacterState = ReturnType<typeof characterState>;
