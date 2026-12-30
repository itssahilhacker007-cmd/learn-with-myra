import React from 'react';
import type { Playback, PlaybackState } from '../../voice/playbackState';
import { pair, type Language } from './presentationContent';

const voice = pair('Voice', 'आवाज');
const microphone = pair('Microphone unavailable · Not listening', 'मायक्रोफोन उपलब्ध नाही · ऐकणे बंद आहे');
const silent = pair('Speech unavailable. Read the board instead.', 'ध्वनी उपलब्ध नाही. फळ्यावरील मजकूर वाचा.');
const available = pair('English audio available in the classroom.', 'वर्गात इंग्रजी ध्वनी उपलब्ध आहे.');
const preparing = pair('Preparing English audio…', 'इंग्रजी ध्वनी तयार होत आहे…');
const speaking = pair('MISS. MYRA is speaking in English.', 'मिस मायरा इंग्रजीत बोलत आहेत.');
const stop = pair('Stop audio', 'ध्वनी थांबवा');
const listen = pair('Listen', 'ऐका');

// Observation and interruption only. The classroom owns eligibility and initiation.
type Output = Pick<Playback, 'snapshot' | 'subscribe' | 'stop'>;
type Props = { lang: Language; output?: Output; turn?: string };
const off: PlaybackState = Object.freeze({ phase: 'unavailable' });
const idle = () => off;
const disconnected = () => () => {};

export function outputStatus(snapshot: PlaybackState, turn?: string) {
  if (turn && snapshot.turn === turn && !snapshot.disabled) {
    if (snapshot.phase === 'playing') return { label: speaking, active: true };
    if (snapshot.phase === 'requesting' || snapshot.phase === 'decoding') {
      return { label: preparing, active: true };
    }
    if (snapshot.phase === 'ready') return { label: available, active: false };
  }
  return { label: silent, active: false };
}

export function VoicePresentation({ lang, output, turn }: Props) {
  const snapshot = React.useSyncExternalStore(output?.subscribe ?? disconnected, output?.snapshot ?? idle, idle);
  const status = outputStatus(snapshot, turn);
  // A returning turn or shared snapshot must never revive an older handler.
  const binding = React.useMemo(() => ({ output, snapshot, turn }), [output, snapshot, turn]);
  const current = React.useRef<typeof binding | null>(null);
  React.useLayoutEffect(() => {
    current.current = binding;
    return () => { current.current = null; };
  }, [binding]);
  function cancel() {
    if (!status.active || !output || current.current !== binding || output.snapshot() !== snapshot) return;
    current.current = null;
    output.stop();
  }
  return <section className="myra-voice" lang={lang} aria-label={voice[lang]}>
    <h3>{voice[lang]}</h3>
    <p role="status">{status.label[lang]}</p>
    <button type="button" disabled={!status.active} onClick={cancel}>
      {(status.active ? stop : listen)[lang]}
    </button>
    <p>{microphone[lang]}</p>
  </section>;
}
