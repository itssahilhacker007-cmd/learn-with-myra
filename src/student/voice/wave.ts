// Mirrors the output policy in education/voice/policy.ts without Node APIs.
export const MAX_SPEECH_BYTES = 2 * 1024 * 1024;

export function isSpeechWave(bytes: Uint8Array): boolean {
  if (!(bytes instanceof Uint8Array) || bytes.length < 44 || bytes.length > MAX_SPEECH_BYTES) return false;
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  const word = (offset: number) => view.getUint16(offset, true);
  const size = (offset: number) => view.getUint32(offset, true);
  const tag = (i: number) => String.fromCharCode(bytes[i], bytes[i + 1], bytes[i + 2], bytes[i + 3]);
  if (tag(0) !== 'RIFF' || size(4) !== bytes.length - 8 || tag(8) !== 'WAVE') return false;

  let format = false;
  let data = false;
  for (let offset = 12; offset < bytes.length;) {
    if (offset + 8 > bytes.length) return false;
    const name = tag(offset);
    const length = size(offset + 4);
    const start = offset + 8;
    offset = start + length + (length % 2);
    if (offset > bytes.length) return false;
    if (name === 'fmt ') {
      if (format || (length !== 16 && !(length === 18 && word(start + 16) === 0))) return false;
      if (word(start) !== 1 || word(start + 2) !== 1 || size(start + 4) !== 22050 ||
          size(start + 8) !== 44100 || word(start + 12) !== 2 || word(start + 14) !== 16) return false;
      format = true;
    } else if (name === 'data') {
      if (!format || data || !length || length % 2 !== 0) return false;
      data = true;
    } else if (name !== 'LIST' && name !== 'JUNK' && name !== 'fact') {
      return false;
    }
  }
  return data;
}
