/** Opt-in only. Run after build:student with the installed loopback provider. */
import { randomUUID } from 'node:crypto';
import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir, freemem } from 'node:os';
import path from 'node:path';
import { setTimeout as wait } from 'node:timers/promises';
import { createStudentServer } from '../../education/studentServer';
import { ReadyTeachingModel } from '../../education/teaching/readiness';
import { LocalOllamaProvider } from '../../education/teacher';
import { instructionBody } from '../../fixtures/education/instruction-api.synthetic';

async function run() {
  const provider = new LocalOllamaProvider();
  console.log('resident before startup', await provider.resident(AbortSignal.timeout(2000)));
  const localModel = new ReadyTeachingModel(provider);
  const dir = await mkdtemp(path.join(tmpdir(), 'myra-readiness-'));
  const start = performance.now();
  const server = createStudentServer({ port: 0, syntheticApi: {
    studentDataDir: path.join(dir, 'Learn with MYRA Student'), localModel,
    bindingKey: 'synthetic', identitySecret: Buffer.alloc(32, 1), ledgerSecret: Buffer.alloc(32, 2),
    provisionSyntheticLearner: true,
  } });
  const ms = (since = start) => Math.round(performance.now() - since);
  async function ready() {
    const began = performance.now();
    while (localModel.state !== 'ready' && ms(began) < 125000 && localModel.state !== 'unavailable') await wait(25);
    console.log(localModel.state, ms(), 'free MiB', Math.round(freemem()/1048576));
    if (localModel.state !== 'ready') throw Error('Preparation failed');
  }
  try {
    const origin = await server.listen();
    const listening = performance.now();
    console.log('listening', ms(), localModel.state);
    const headers = { 'x-myra-student-launch': server.capability, 'content-type': 'application/json' };
    const api = origin + '/api/education/v1';
    const get = async (route: string) => (await fetch(api + route, { headers })).json();
    const post = (route: string, input: unknown, signal?: AbortSignal) => fetch(api + route,
      { headers, method: 'POST', body: JSON.stringify(input), signal });
    for (const url of [origin+'/', api+'/progress']) {
      const res = await fetch(url, { headers });
      await res.arrayBuffer();
      console.log('dashboard', res.status, ms(), localModel.state);
    }
    await ready();
    console.log('preparation ms', ms(listening));
    for (const [requestedLanguage, objective, ...texts] of [
      ['en','turning','What changes when I turn it?', 'Explain that again.'],
      ['en','light','Which side is lit?', 'Explain that again.', 'Can you make it easier?'],
      ['en','light','Give another example.'],
      ['mr','light','खूण का उजळते?'],
      ['mixed','light','Which बाजू is lit?'],
      ['en','light','cancel','Which side is lit?'],
    ]) {
      const session = await (await post('/sessions', {requestedLanguage,topicId:'demo:topic:lamp-globe-model'})).json();
      const route = '/sessions/'+session.sessionId+'/instruction';
      const initial = await get(route);
      let view = await (await post(route, instructionBody(initial,
        {kind:'start',objectiveId:objective==='light'?'demo:objective:describe-light':'demo:objective:describe-turning'},randomUUID()))).json();
      for (const text of texts) {
        const began = performance.now();
        const abort = new AbortController();
        const response = post(route, instructionBody(view,{kind:'doubt',text:text==='cancel'?'Which side is lit?':text},randomUUID()),abort.signal);
        if (text === 'cancel') {
          await wait(200);
          console.log('before abort',localModel.state);
          abort.abort();
          await response.catch(() => {});
          await wait(100);
          console.log('after abort',localModel.state,'unchanged', (await get(route)).revision===view.revision);
          await ready();
          console.log('recovery ms',ms(began));
          continue;
        }
        const res = await response;
        const data = await res.json();
        if (res.ok) view = data;
        const d = data.display;
        console.log(JSON.stringify({requestedLanguage,objective,text,status:res.status,ms:ms(began),
          kind:d?.response?.explanationReview ?? d?.purpose,language:d?.response?.responseLanguage ?? d?.actualLanguage,
          output:d?.response?.explanation ?? d?.text ?? data.error?.message}));
      }
    }
  } finally {
    const began = performance.now();
    await server.close();
    console.log('shutdown',ms(began),localModel.state);
    await rm(dir,{recursive:true,force:true});
  }
}
if (process.env.MYRA_P5A_LIVE === '1') void run();
