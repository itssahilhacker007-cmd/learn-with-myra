import assert from 'node:assert/strict';
import { test } from 'node:test';
import { isSpeechWave, MAX_SPEECH_BYTES } from '../../src/student/voice/wave';

function chunk(tag: string, payload: Buffer) {
  const header = Buffer.alloc(8);
  header.write(tag);
  header.writeUInt32LE(payload.length, 4);
  return Buffer.concat([header, payload, Buffer.alloc(payload.length % 2)]);
}
function riff(...chunks: Buffer[]) {
  const bytes = Buffer.concat([Buffer.from('RIFF0000WAVE'), ...chunks]);
  bytes.writeUInt32LE(bytes.length - 8, 4);
  return bytes;
}
const pcm = Buffer.from('010001002256000044ac000002001000', 'hex');
const fmt = chunk('fmt ', pcm);
const samples = chunk('data', Buffer.from([0,128,255,127]));
const wave = () => riff(fmt, samples);

test('accepts mono PCM16, sliced input and allowed padded ancillary chunks', () => {
  assert.ok(isSpeechWave(wave()));
  const extended = chunk('fmt ', Buffer.concat([pcm, Buffer.alloc(2)]));
  const bytes = riff(chunk('JUNK', Buffer.alloc(3)), extended, chunk('fact', Buffer.alloc(4)),
    samples, chunk('LIST', Buffer.alloc(5)));
  assert.ok(isSpeechWave(Buffer.concat([Buffer.alloc(7), bytes]).subarray(7)));
  assert.equal(isSpeechWave(bytes.subarray(0, -1)), false);
  assert.equal(isSpeechWave(riff(fmt, samples, chunk('LIST', Buffer.alloc(3)).subarray(0, -1))), false);
});

for (const [name, offset, value] of [
  ['RIFF', 0, 0], ['container size', 4, 1], ['WAVE', 8, 0], ['format length', 16, 17],
  ['encoding', 20, 3], ['channels', 22, 2], ['sample rate', 24, 16000], ['byte rate', 28, 22050],
  ['alignment', 32, 4], ['sample width', 34, 8], ['data overrun', 40, 12],
] as const) test('rejects incorrect ' + name, () => {
  const bytes = wave();
  bytes.writeUInt16LE(value, offset);
  assert.equal(isSpeechWave(bytes), false);
});

test('rejects every truncated prefix, partial headers and impossible chunk sizes', () => {
  const bytes = wave();
  for (let end = 0; end < bytes.length; end++) assert.equal(isSpeechWave(bytes.subarray(0, end)), false);
  for (let n = 1; n < 8; n++) assert.equal(isSpeechWave(riff(fmt, samples, Buffer.alloc(n))), false);
  bytes.writeUInt32LE(0xffffffff, 40);
  assert.equal(isSpeechWave(bytes), false);
});

test('requires a single complete format before one nonempty aligned data chunk', () => {
  const junk = chunk('JUNK', Buffer.alloc(32));
  for (const bytes of [riff(junk, samples), riff(fmt, junk), riff(samples, fmt), riff(fmt, fmt, samples),
    riff(fmt, samples, samples), riff(fmt, chunk('data', Buffer.alloc(0))), riff(fmt, chunk('data', Buffer.alloc(3))),
    riff(fmt, samples, chunk('abcd', Buffer.alloc(2))), riff(chunk('fmt ', Buffer.concat([pcm, Buffer.from([1,0])])), samples),
    Buffer.concat([wave(), Buffer.alloc(8)])]) assert.equal(isSpeechWave(bytes), false);
});

test('exact 2 MiB is permitted and one additional byte is rejected', () => {
  assert.equal(MAX_SPEECH_BYTES, 2097152);
  const max = riff(fmt, chunk('data', Buffer.alloc(2097152 - 44)));
  assert.ok(isSpeechWave(max));
  assert.equal(isSpeechWave(Buffer.concat([max, Buffer.alloc(1)])), false);
  assert.equal(isSpeechWave(riff(fmt, chunk('data', Buffer.alloc(2097152 - 42)))), false);
});
