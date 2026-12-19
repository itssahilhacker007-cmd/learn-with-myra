import { SpeechError, type EducationClient } from '../api/educationClient';
import type { createSessionOwner } from '../classroom/sessionState';
import type { createTeachingOwner, Established } from '../classroom/teachingState';
import { audioBudget, type AudioAdapter } from './webAudio';

type Teaching = Pick<ReturnType<typeof createTeachingOwner>, 'classroom' | 'snapshot' | 'subscribe'>;
type Sessions = Pick<ReturnType<typeof createSessionOwner>, 'snapshot' | 'subscribe'>;
type Phase = 'unavailable' | 'ready' | 'requesting' | 'decoding' | 'playing' | 'failed' | 'disposed';
export type PlaybackState = { phase: Phase; turn?: string; disabled?: boolean; message?: string };

export function explanation(room: Established, state: ReturnType<Teaching['snapshot']>, synthetic: boolean) {
  if (state.status !== 'delivered' || room.session.state !== 'active') return;
  const { attempt, response } = state;
  const { sessionId, topicId } = room.session;
  if (attempt.request.intent !== 'explain' || response.intent !== 'explain' || response.hint ||
      response.responseLanguage !== 'en' || attempt.sessionId !== sessionId || response.sessionId !== sessionId ||
      attempt.topicId !== topicId || response.topicId !== topicId || room.context.detail.topicId !== topicId ||
      !/^turn:[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/.test(response.turnId) ||
      !response.explanation.trim() || response.explanation.length > 2000) return;
  if (response.state === 'ready' && ['reviewed', 'unreviewed_ai'].includes(response.explanationReview) ||
      synthetic && response.state === 'uncertain' && response.explanationReview === 'unreviewed_ai') return response;
}

const unavailable = 'Audio is unavailable. You can still read the explanation.';
const messages: Record<SpeechError['kind'], string> = {
  access: 'Student access has ended. Reopen the student application.',
  inactive: 'This learning session is no longer active.',
  busy: 'MYRA is busy. Please try again later.',
  timeout: 'Audio took too long to prepare.',
  transport: 'Audio could not be received. Please try again.',
  service: 'English audio is unavailable right now.',
  invalid: unavailable, content: unavailable, media: unavailable, unexpected: unavailable, cancelled: '',
};

function safely(action: () => void) {
  try { action(); } catch { /* Keep presentation failures out of the shared publisher. */ }
}

export function createPlayback(client: Pick<EducationClient, 'speech'>, sessions: Sessions,
  teaching: Teaching, audio: AudioAdapter, synthetic: boolean) {
  const room = teaching.classroom;
  const listeners = new Set<() => void>();
  let state: PlaybackState = { phase: 'unavailable' };
  let visible = false;
  let disposed = false;
  let denied: string | undefined;
  let blockedTurn: string | undefined;
  // Retire superseded identities even if the retained Classroom is hidden.
  // Store no explanation text or audio. The registry holds at most 32 turns.
  const retired = new Set<string>();
  let delivered = explanation(room, teaching.snapshot(), synthetic)?.turnId;
  let active: AbortController | undefined;
  let handle: ReturnType<AudioAdapter['open']> | undefined;
  function candidate() {
    if (disposed || !visible || sessions.snapshot() !== room) return;
    const response = explanation(room, teaching.snapshot(), synthetic);
    if (response && !retired.has(response.turnId)) return response;
  }
  function publish(next: PlaybackState) {
    state = next;
    for (const notify of listeners) safely(notify);
  }
  function idleSnapshot(message?: string): PlaybackState {
    const response = candidate();
    if (!response) return { phase: disposed ? 'disposed' : 'unavailable' };
    const turn = response.turnId;
    const reason = denied || (blockedTurn === turn ? unavailable : message);
    return { phase: reason ? 'failed' : 'ready', turn, message: reason,
      disabled: !!denied || blockedTurn === turn || !audio.available() };
  }
  let cleanup: { message?: string } | undefined;
  function reset(message?: string) {
    if (cleanup) {
      // Authority changed inside release or a subscriber. Update readers immediately,
      // leaving resource retirement and notification to the outer reset.
      cleanup.message = undefined;
      state = idleSnapshot();
      return;
    }
    cleanup = { message };
    try {
      const operation = active;
      const resources = handle;
      active = undefined;
      handle = undefined;
      safely(() => operation?.abort());
      safely(() => resources?.release());
      state = idleSnapshot(cleanup.message);
      // A reader may have missed a return to an earlier presentation. Track the
      // actual snapshot offered to each listener, and bound only callbacks that
      // changed authority from the same idle presentation in this reset.
      const readers = Array.from(listeners, notify => ({
        notify, last: undefined as PlaybackState | undefined, changed: new Set<string>(),
      }));
      let changed;
      do {
        changed = false;
        for (const reader of readers) {
          if (!listeners.has(reader.notify) || reader.last === state) continue;
          const key = JSON.stringify([state.phase, state.disabled, state.message]);
          if (reader.changed.has(key)) continue;
          reader.last = state;
          safely(reader.notify);
          if (reader.last !== state) {
            reader.changed.add(key);
            changed = true;
          }
        }
      } while (changed);
    } finally {
      cleanup = undefined;
      if (disposed) listeners.clear();
    }
  }
  const detachTeaching = teaching.subscribe(() => safely(() => {
    const snapshot = teaching.snapshot();
    const next = explanation(room, snapshot, synthetic)?.turnId;
    if (delivered && delivered !== next) {
      retired.add(delivered);
      if (retired.size > 32) retired.delete(retired.values().next().value!);
    }
    delivered = next;
    if (snapshot.status === 'inactive' || (snapshot.status === 'message' && snapshot.outcome === 'inactive') ||
        ('phase' in snapshot && snapshot.phase === 'inactive')) denied = messages.inactive;
    if ('reason' in snapshot && snapshot.reason === 'access') denied = messages.access;
    reset();
  }));
  const detachSession = sessions.subscribe(() => {
    if (sessions.snapshot() !== room) dispose();
  });
  const detachAudio = audio.subscribe(() => {
    if (!cleanup && !active && !disposed) publish(idleSnapshot(state.message));
  });
  function dispose() {
    if (disposed) return;
    disposed = true;
    retired.clear();
    detachTeaching();
    detachSession();
    detachAudio();
    reset();
  }
  async function listen(turn: string) {
    if (cleanup) return;
    const activationBudget = audioBudget();
    const response = candidate();
    if (!response || turn !== response.turnId || denied || blockedTurn === turn || active || !audio.available()) return;
    const operation = active = new AbortController();
    const current = () => active === operation && !operation.signal.aborted &&
      candidate() === response && response.turnId === turn;
    function fail(error?: unknown) {
      if (active !== operation) return;
      const kind = error instanceof SpeechError ? error.kind : 'unexpected';
      if (kind === 'access' || kind === 'inactive') denied = messages[kind];
      if (kind === 'content' || kind === 'invalid') blockedTurn = turn;
      reset(messages[kind]);
    }
    try {
      const output = handle = audio.open(operation.signal, current, () => fail(), activationBudget);
      const activation = output.activate();
      publish({ phase: 'requesting', turn });
      await activation;
      if (!current()) return;
      output.authorizeSpeech();
      const bytes = await client.speech(room.session.sessionId, { turnId: response.turnId }, operation.signal, current);
      if (!current()) return;
      const decoding = output.decode(bytes);
      publish({ phase: 'decoding', turn });
      const buffer = await decoding;
      if (!current()) return;
      output.play(buffer, () => { if (current()) reset(); });
      if (current()) publish({ phase: 'playing', turn });
    } catch (error) { fail(error); }
  }
  return {
    snapshot: () => state,
    subscribe(listener: () => void) {
      listeners.add(listener);
      return () => { listeners.delete(listener); };
    },
    listen,
    stop() { if (active) reset(); },
    setVisible(next: boolean) {
      if (disposed || visible === next) return;
      visible = next;
      reset();
    },
    accessLost() {
      if (disposed || denied === messages.access) return;
      denied = messages.access;
      reset();
    },
    dispose,
  };
}

export type Playback = ReturnType<typeof createPlayback>;
