import assert from 'node:assert/strict';
import { test } from 'node:test';
import { createWebAudio } from '../../src/student/voice/webAudio';

const pcm = (length = 8) => ({ sampleRate: 22050, numberOfChannels: 1, length, duration: length / 22050 } as AudioBuffer);
function fixture(failure = '') {
  const calls: string[] = [];
  const record = (action: string) => {
    calls.push(action);
    if (failure === action) throw new Error(action);
  };
  const node = {
    onended: null as null | (() => void), buffer: null as AudioBuffer | null,
    connect() { record('connect'); }, disconnect() { record('disconnect'); },
    start() { record('start'); }, stop() { record('stop'); },
  };
  const ctx = {
    state: 'suspended', sampleRate: 22050, destination: {}, onstatechange: null as null | (() => void),
    async resume() { record('resume'); ctx.state = 'running'; },
    async close() { record('close'); ctx.state = 'closed'; },
    async decodeAudioData(_input: ArrayBuffer) { record('decode'); return pcm(); },
    createBufferSource() { record('source'); return node; },
  };
  const audio = createWebAudio(options => {
    assert.deepEqual(options, { sampleRate: 22050 });
    record('create');
    return ctx as unknown as AudioContext;
  });
  const signal = new AbortController();
  const open = () => audio.open(signal.signal, () => true, () => calls.push('interrupted'));
  const output = open();
  return { ctx, calls, node, audio, output, open, signal };
}

test('activation is deliberate, exact-range copy, one source, interruption and idempotent cleanup', async () => {
  const { output, calls, ctx, open, node, audio } = fixture();
  assert.deepEqual(calls, []);
  await output.activate();
  assert.throws(open);
  const bytes = new Uint8Array([9,1,2,9]);
  ctx.decodeAudioData = async data => {
    assert.notEqual(data, bytes.buffer);
    assert.deepEqual([...new Uint8Array(data)], [1,2]);
    return pcm();
  };
  const buffer = await output.decode(bytes.subarray(1,3));
  output.play(buffer, () => calls.push('ended'));
  const stale = node.onended!;
  assert.throws(() => output.play(buffer, () => {}));
  ctx.state = 'suspended';
  ctx.onstatechange!();
  output.release();
  output.release();
  stale();
  assert.equal(node.onended, null);
  assert.equal(node.buffer, null);
  await Promise.resolve();
  assert.ok(audio.available());
  assert.deepEqual(calls, ['create','resume','source','connect','start','interrupted','stop','disconnect','close']);
});

for (const stage of ['activate', 'decode']) for (const elapsed of [4999,5000,5001]) {
  test(stage + ' absolute boundary before timer callback at ' + elapsed, async t => {
    const { ctx, output } = fixture();
    let now = 0;
    t.mock.method(performance, 'now', () => now);
    t.mock.method(Date, 'now', () => 0);
    if (stage === 'decode') await output.activate();
    else ctx.resume = async () => { ctx.state = 'running'; };
    const attempt = stage === 'activate' ? output.activate() : output.decode(new Uint8Array(4));
    now = elapsed;
    if (elapsed < 5000) await attempt;
    else await assert.rejects(attempt);
    output.release();
  });
}

for (const stage of ['activate', 'decode']) test(stage + ' watchdog and unsettled native work', async t => {
  t.mock.timers.enable({ apis: ['setTimeout'] });
  const { ctx, output, audio, open, calls } = fixture();
  let release!: () => void;
  const ready = new Promise<void>(resolve => { release = resolve; });
  if (stage === 'activate') ctx.resume = () => ready;
  else {
    await output.activate();
    ctx.decodeAudioData = async () => { await ready; return pcm(); };
  }
  const attempt = stage === 'activate' ? output.activate() : output.decode(new Uint8Array(4));
  t.mock.timers.tick(5000);
  await assert.rejects(attempt);
  output.release();
  await Promise.resolve();
  if (stage === 'decode') {
    assert.equal(audio.available(), false);
    assert.throws(open);
  }
  release();
  await new Promise<void>(resolve => setImmediate(resolve));
  assert.ok(audio.available());
  assert.ok(!calls.includes('start'));
});

test('wall clock includes context creation and rejects an unsupported actual sample rate', async t => {
  const { output, ctx } = fixture();
  ctx.sampleRate = 48000;
  await assert.rejects(output.activate());
  output.release();
  let wall = 0;
  t.mock.method(Date, 'now', () => wall);
  const slow = createWebAudio(() => { wall = 5000; return ctx as unknown as AudioContext; });
  const handle = slow.open(new AbortController().signal, () => true, () => {});
  ctx.sampleRate = 22050;
  await assert.rejects(handle.activate());
  handle.release();
});

test('decode checks mono, rate, frame and duration bounds before any source is created', async () => {
  const { output, ctx, calls } = fixture();
  await output.activate();
  for (const length of [1,1048554]) {
    ctx.decodeAudioData = async () => pcm(length);
    assert.equal((await output.decode(new Uint8Array(4))).length, length);
  }
  for (const change of [{ numberOfChannels: 2 }, { sampleRate: 48000 }, { length: 0 }, { length: 1.2 },
    { length: 1048555, duration: 1048555/22050 }, { duration: Infinity }, { duration: NaN }, { duration: 0 },
    { duration: 48 }, { duration: 1 }]) {
    const invalid = { ...pcm(), ...change } as AudioBuffer;
    ctx.decodeAudioData = async () => invalid;
    await assert.rejects(output.decode(new Uint8Array(4)));
    assert.throws(() => output.play(invalid, () => {}));
  }
  await assert.rejects(output.decode(new Uint8Array(2097153)));
  assert.ok(!calls.includes('source'));
  output.release();
});

for (const failure of ['create','resume','decode','source','connect','start','stop','disconnect','close']) {
  test('audio failure contained at ' + failure, async () => {
    const { output, calls, audio } = fixture(failure);
    if (['create','resume'].includes(failure)) await assert.rejects(output.activate());
    else {
      await output.activate();
      if (failure === 'decode') await assert.rejects(output.decode(new Uint8Array(4)));
      else {
        const buffer = await output.decode(new Uint8Array(4));
        if (['source','connect','start'].includes(failure)) assert.throws(() => output.play(buffer, () => {}));
        else output.play(buffer, () => {});
      }
    }
    output.release();
    await Promise.resolve();
    assert.equal(audio.available(), failure !== 'close');
    if (failure === 'stop') assert.ok(calls.includes('disconnect'));
  });
}

for (const elapsed of [4999, 5000, 5001, 'source', 'buffer', 'connect', 'stop'] as const) {
  test('PB-F02 source start handoff ' + elapsed, async t => {
    const { output, calls, ctx, node } = fixture();
    let now = 0;
    t.mock.method(performance, 'now', () => now);
    t.mock.method(Date, 'now', () => 0);
    await output.activate();
    const buffer = await output.decode(new Uint8Array(4));
    if (typeof elapsed === 'number') now = elapsed;
    if (elapsed === 'stop') output.release();
    if (elapsed === 'source') ctx.createBufferSource = () => { now = 5000; return node; };
    if (elapsed === 'buffer') {
      let stored: AudioBuffer | null = null;
      Object.defineProperty(node, 'buffer', {
        get: () => stored, set(value) { stored = value; now = 5000; },
      });
    }
    if (elapsed === 'connect') node.connect = () => { now = 5000; };
    try { output.play(buffer, () => {}); } catch { /* check actual source calls below */ }
    const cleanedBeforeRelease = calls.includes('disconnect') && node.onended === null && node.buffer === null;
    output.release();
    assert.equal(calls.filter(action => action === 'start').length, elapsed === 4999 ? 1 : 0);
    if (elapsed === 5000 || elapsed === 5001 || elapsed === 'stop') assert.ok(!calls.includes('source'));
    if (elapsed === 'source' || elapsed === 'buffer' || elapsed === 'connect') {
      assert.ok(cleanedBeforeRelease);
      assert.equal(node.onended, null);
      assert.equal(node.buffer, null);
      assert.ok(calls.includes('disconnect'));
      assert.ok(calls.includes('stop'));
    }
  });
}
