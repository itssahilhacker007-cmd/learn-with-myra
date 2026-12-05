import type { Language } from '../../shared/education/contracts.v1';
export type Preview = { outcome: 'accepted'|'uncertain'|'no_speech'; transcript?: string; detectedLanguage?: Language };
export interface Recognizer {
  readonly simulated: boolean;
  recognize(audio: Buffer, language: Language, signal: AbortSignal): Promise<Preview>;
}
export interface Synthesizer { speak(text: string, signal: AbortSignal): Promise<Buffer> }
export type VoiceState = 'idle'|'listening'|'transcribing'|'confirmation_required'|'thinking'|'speaking'|'interrupted'|'cancelled'|'unavailable'|'error';
export class VoiceLifecycle {
  private operation?: string;
  state: VoiceState = 'idle';
  begin(operation: string) { this.operation = operation; this.state = 'idle'; }
  update(operation: string, state: VoiceState) {
    if (operation !== this.operation) return false;
    this.state = state;
    if (['idle','cancelled','interrupted','error','unavailable'].includes(state)) this.operation = undefined;
    return true;
  }
}
