import { MAX_SPEECH_BYTES } from './wave';

const rate = 22050;
const maxFrames = 1048554;
function validate(buffer: AudioBuffer) {
  if (buffer.sampleRate !== rate || buffer.numberOfChannels !== 1 ||
      !Number.isSafeInteger(buffer.length) || buffer.length < 1 || buffer.length > maxFrames ||
      !Number.isFinite(buffer.duration) || buffer.duration <= 0 || buffer.duration > maxFrames / rate ||
      Math.abs(buffer.duration - buffer.length / rate) > 1e-6) throw new Error('Invalid decoded audio');
}

function safely(clean: () => void) {
  try { clean(); } catch { /* An audio cleanup failure must not block educational work. */ }
}

// Both activation and decoding get their own absolute budget. The underlying native
// promise can outlive this wait, so resource admission is tracked separately.
export function audioBudget() {
  const start = performance.now();
  const wall = Date.now();
  return () => 5000 - Math.max(performance.now() - start, Date.now() - wall);
}

function bounded<T>(signal: AbortSignal, remaining: () => number,
  work: (check: () => void, budget: () => number) => Promise<T>): Promise<T> {
  return new Promise<T>((resolve, reject) => {
    let finished = false;
    let timer: ReturnType<typeof setTimeout>;
    function finish() {
      finished = true;
      clearTimeout(timer);
      signal.removeEventListener('abort', fail);
    }
    function fail() {
      finish();
      reject(new Error('Audio operation unavailable'));
    }
    function check() {
      if (finished || signal.aborted || remaining() <= 0) throw new Error('Audio operation expired');
    }
    signal.addEventListener('abort', fail, { once: true });
    timer = setTimeout(fail, Math.max(0, remaining()));
    try {
      check();
      work(check, remaining).then(value => {
        check();
        finish();
        resolve(value);
      }).catch(fail);
    } catch { fail(); }
  });
}

// One instance per StudentApp, retained across learner and teaching-owner replacement.
export function createWebAudio(make = (options: AudioContextOptions) => new AudioContext(options)) {
  let occupied = false;
  const listeners = new Set<() => void>();
  return {
    available: () => !occupied,
    subscribe(listener: () => void) {
      listeners.add(listener);
      return () => { listeners.delete(listener); };
    },
    open(signal: AbortSignal, current: () => boolean, interrupted: () => void, activation?: () => number) {
      if (occupied || signal.aborted || !current()) throw new Error('Audio unavailable');
      occupied = true;
      let context: AudioContext | undefined;
      let source: AudioBufferSourceNode | undefined;
      let released = false;
      let decoding = false;
      let activationRemaining = () => 0;
      let decodeRemaining = () => 0;
      let closed = false;
      let freed = false;
      function free() {
        if (!released || !closed || decoding || freed) return;
        freed = true;
        occupied = false;
        for (const listener of listeners) safely(listener);
      }
      function release() {
        if (released) return;
        released = true;
        const node = source;
        source = undefined;
        if (node) {
          safely(() => { node.onended = null; });
          safely(() => node.stop());
          safely(() => node.disconnect());
          safely(() => { node.buffer = null; });
        }
        const ctx = context;
        context = undefined;
        if (!ctx) { closed = true; free(); return; }
        safely(() => { ctx.onstatechange = null; });
        // On close failure retain the admission lock, never accumulate contexts.
        safely(() => {
          if (ctx.state === 'closed') { closed = true; free(); return; }
          void ctx.close().then(() => { closed = true; free(); }, () => {});
        });
      }
      function running() {
        if (released || signal.aborted || !current() || !context ||
            context.state !== 'running' || context.sampleRate !== rate) throw new Error('Audio unavailable');
        return context;
      }
      return {
        release,
        authorizeSpeech() {
          running();
          if (activationRemaining() <= 0) throw new Error('Activation expired');
        },
        activate: () => bounded(signal, activation ?? audioBudget(), async (check, budget) => {
          if (released || context || !current()) throw new Error('Audio unavailable');
          activationRemaining = budget;
          const ctx = context = make({ sampleRate: rate });
          check();
          if (ctx.sampleRate !== rate) throw new Error('Unsupported sample rate');
          if (ctx.state === 'suspended') await ctx.resume();
          check();
          running();
          ctx.onstatechange = () => {
            if (!released && ctx.state !== 'running') interrupted();
          };
        }),
        decode: (bytes: Uint8Array) => bounded(signal, audioBudget(), async (check, budget) => {
          const ctx = running();
          if (decoding || !bytes.length || bytes.length > MAX_SPEECH_BYTES) throw new Error('Invalid audio');
          const copy = new Uint8Array(bytes).buffer;
          check();
          decoding = true;
          try {
            const buffer = await ctx.decodeAudioData(copy);
            check();
            running();
            validate(buffer);
            decodeRemaining = budget;
            return buffer;
          } finally {
            decoding = false;
            free();
          }
        }),
        play(buffer: AudioBuffer, ended: () => void) {
          validate(buffer);
          const ctx = running();
          if (source || decoding) throw new Error('Audio busy');
          if (decodeRemaining() <= 0) throw new Error('Decode expired');
          const node = source = ctx.createBufferSource();
          node.buffer = buffer;
          node.onended = () => {
            if (source === node && current()) ended();
          };
          node.connect(ctx.destination);
          running();
          if (decodeRemaining() <= 0) {
            release();
            throw new Error('Decode expired');
          }
          node.start();
        },
      };
    },
  };
}

export type AudioAdapter = ReturnType<typeof createWebAudio>;
