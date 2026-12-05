import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { mkdtemp, rm, stat } from 'node:fs/promises';
import { createRequire } from 'node:module';
import { tmpdir } from 'node:os';
import path from 'node:path';
import type { TestContext } from 'node:test';
import type { createStudentServer } from '../../education/studentServer';
import { DatabaseSync } from 'node:sqlite';
import { CurriculumTeachingService } from '../../education/curriculum/teachingService';
import { TeachingEngine } from '../../education/teaching/engine';
import type { Recognizer, Synthesizer } from '../../education/voice/types';
import { syntheticApiCatalog } from '../../fixtures/education/api.synthetic';

const createServer: typeof createStudentServer = createRequire(import.meta.url)('../../dist/student-server.cjs').createStudentServer;
export const topic = 'demo:topic:lamp-globe-model';
export const hint = { conceptId: 'demo:concept:lit-side', intent: 'hint', hintLevel: 1 };
export const explanation = 'The marked side faces the fixed lamp in this fictional model.';
export const message = () => ({ message: 'Explain the fictional model.', clientRequestId: randomUUID() });
export const choice = (correct = true) => ({ kind: 'choice', optionId: correct ? 'marked-side' : 'far-side' });
export const responses = [
  { questionId: 'demo:question:lamp-a', answer: choice() },
  { questionId: 'demo:question:lamp-text', answer: { kind: 'text', text: 'marked side' } },
  { questionId: 'demo:question:lamp-order', answer: { kind: 'arrangement', itemIds: ['look', 'name'] } },
];
export const incomplete = () => ({ clientRequestId: randomUUID(), completion: 'incomplete', responses: [] });
export function wave(rate: number) {
  const bytes = Buffer.from('524946462600000057415645666d74201000000001000100803e0000007d00000200100064617461020000000000','hex');
  bytes.writeUInt32LE(rate, 24);
  bytes.writeUInt32LE(rate * 2, 28);
  return bytes;
}
export function latch() {
  let release!: () => void;
  const promise = new Promise<void>(resolve => { release = resolve; });
  return { promise, release };
}
type Options = { stt?: Recognizer; tts?: Synthesizer; generate?: (payload: string, signal?: AbortSignal) => Promise<string> };
export async function fixture(t: TestContext, options: Options = {}) {
  const root = await mkdtemp(path.join(tmpdir(), 'myra-system-'));
  const studentDataDir = path.join(root, 'Learn with MYRA Student');
  const catalog = syntheticApiCatalog();
  const calls: string[] = [];
  let now = Date.now();
  const teacher = new CurriculumTeachingService(catalog.index, new TeachingEngine({
    async generate(_system, payload, signal, schema) {
      calls.push(payload);
      if (options.generate) return options.generate(payload, signal);
      const fields = schema?.required as string[] | undefined;
      return JSON.stringify({ explanation, responseLanguage: 'en',
        ...(fields?.includes('questionCandidateIndex') ? { questionCandidateIndex: 0 } : {}),
        ...(fields?.includes('hintText') ? { hintText: 'Look at the marked side.' } : {}) });
    },
  }));
  const servers: ReturnType<typeof createStudentServer>[] = [];
  let observer: DatabaseSync | undefined;
  t.after(async () => {
    closeObserver();
    try { for (const server of servers) if (server.server.listening) await server.close(); }
    finally { await rm(root, { recursive: true, force: true }); }
    await assert.rejects(stat(root), { code: 'ENOENT' });
  });
  async function launch(bindingKey = 'system-fixture-one') {
    const server = createServer({ port: 0, syntheticApi: { bindingKey, studentDataDir, teacher,
      provisionSyntheticLearner: true, ledgerSecret: Buffer.alloc(32, 7), identitySecret: Buffer.alloc(32, 8),
      clock: () => now, voice: { stt: options.stt, tts: options.tts ?? { async speak() { return wave(22050); } } } } });
    servers.push(server);
    const origin = await server.listen();
    assert.equal(new URL(origin).hostname, '127.0.0.1');
    const base = origin + '/api/education/v1';
    const headers = { 'x-myra-student-launch': server.capability };
    const request = (route: string, body?: unknown) => fetch(base + route, body === undefined ? { headers } : {
      method: 'POST', headers: { ...headers, 'content-type': 'application/json' }, body: JSON.stringify(body) });
    async function json(route: string, body?: unknown, status = 200) {
      const r = await request(route, body);
      const data = await r.json();
      assert.equal(r.status, status, route + ' ' + JSON.stringify(data));
      return data;
    }
    const session = async (requestedLanguage = 'en') => (await json('/sessions', { topicId: topic, requestedLanguage }, 201)).sessionId as string;
    const start = (sessionId: string) => json('/activities/start', { sessionId, activityId: 'demo:activity:lamp-practice' });
    const transcribe = (id: string, signal?: AbortSignal) => fetch(base + '/sessions/' + id + '/voice/transcriptions', {
      method: 'POST', headers: { ...headers, 'content-type': 'audio/wav', 'x-myra-input-language': 'en' },
      body: new Uint8Array(wave(16000)), signal });
    return { server, origin, base, headers, request, json, session, start, transcribe };
  }
  const client = await launch();
  function closeObserver() {
    observer?.close();
    observer = undefined;
  }
  return { ...client, launch, root, calls, catalog, closeObserver, advance: (ms: number) => { now += ms; },
    get db() {
      return observer ??= new DatabaseSync(path.join(studentDataDir, "learning", "student-learning.sqlite"), { readOnly: true });
    },
  };
}
