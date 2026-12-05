import { fail } from '../api/errors';
import type { Preview } from './types';
export function checkedPreview(value: Preview): Preview {
  if (!value || !['uncertain','accepted','no_speech'].includes(value.outcome)
    || (value.detectedLanguage !== undefined && !['en','mr','mixed'].includes(value.detectedLanguage))
    || (value.outcome === 'no_speech' ? value.transcript !== undefined :
      typeof value.transcript !== 'string' || !value.transcript.trim() || value.transcript.length > 2000))
    fail(503,'SERVICE_UNAVAILABLE','Invalid recognition result.');
  return { outcome:value.outcome, transcript:value.transcript, detectedLanguage:value.detectedLanguage };
}
