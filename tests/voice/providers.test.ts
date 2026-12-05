import assert from 'node:assert/strict';
import {test} from 'node:test';
import {WindowsSpeech} from '../../education/voice/tts';
import {VoiceRuntime} from '../../education/voice/orchestrator';
import {checkedPreview} from '../../education/voice/language';
test('timeouts withhold late results and retain lock until provider exits',async()=>{
 const runtime=new VoiceRuntime(25),owner=new AbortController();
 let release!:()=>void;
 const pending=runtime.run(owner.signal,()=>new Promise<void>(r=>release=r));
 await assert.rejects(pending,{status:504});await assert.rejects(runtime.run(owner.signal,async()=>1),{status:409});
 release();await new Promise(r=>setImmediate(r));assert.equal(await runtime.run(owner.signal,async()=>1),1);
});
test('invalid provider metadata is rejected',()=>{
 for(const p of [{outcome:'no_speech',transcript:'answer'},{outcome:'accepted',transcript:'a'.repeat(2001)}] as const)
 assert.throws(()=>checkedPreview(p));
});
test('Zira helper returns complete WAV, rejects overflow, and terminates on owner abort',{skip:process.platform!=='win32'},async()=>{
 const provider=new WindowsSpeech(),c=new AbortController();
 assert.equal((await provider.speak('The Moon reflects sunlight.',c.signal)).toString('ascii',0,4),'RIFF');
 await assert.rejects(provider.speak('The Earth revolves around the Sun. '.repeat(57),c.signal));
 const active=provider.speak('Explain the rotation of the Earth.',c.signal);setTimeout(()=>c.abort(),50);await assert.rejects(active);
});
import { spawnSync } from 'node:child_process';
import { userInfo } from 'node:os';
import path from 'node:path';
import { speechEnvironment } from '../../education/voice/tts';

test('invalid or ambiguous Windows root cannot trigger environment inheritance', {skip:process.platform!=='win32'}, () => {
  for (const parent of [{}, {SystemRoot:'relative'}, {SystemRoot:process.cwd()},
    {SystemRoot:process.env.SystemRoot, SYSTEMROOT:process.env.SystemRoot}])
    assert.throws(() => speechEnvironment(parent), {code:'CONTENT_UNAVAILABLE'});
});

test('actual Windows child receives only controlled configuration', {skip:process.platform!=='win32'}, () => {
  const root = process.env.SystemRoot!;
  const cleared = ['HOMEDRIVE','HOMEPATH','LOGONSERVER','TEMP','USERDOMAIN','USERNAME'];
  const expected = {SystemRoot:root, WINDIR:root, SYSTEMDRIVE:root.slice(0,2),
    PATH:path.join(root,'System32'), USERPROFILE:userInfo().homedir,
    ...Object.fromEntries(cleared.map(key=>[key,'']))};
  const parent:NodeJS.ProcessEnv = {sYsTeMrOoT:root, TSX_DISABLE_CACHE:'1'};
  for (const key of [...Object.keys(expected).filter(k=>k!=='SystemRoot'), 'MYRA_STUDENT_CAPABILITY',
    'PRIVATE_CONFIG','PROVIDER_API_KEY','PSModulePath']) parent[key.toLowerCase()]='fixture-only';
  // The intermediate process has its own environment. Never mutate the test runner.
  const inspect = "process.stdout.write(JSON.stringify(Object.entries(process.env).map(([k,v])=>[k,v===JSON.parse(process.argv[1])[k]])))";
  const driver = [
    "import {spawnSync} from 'node:child_process'",
    "import {speechEnvironment} from './education/voice/tts.ts'",
    "const r=spawnSync(process.execPath,['-e',process.argv[1],process.argv[2]],{env:speechEnvironment()})",
    "if(r.status!==0)process.exit(2);process.stdout.write(r.stdout)",
  ].join(';');
  const result=spawnSync(process.execPath,['--import','tsx','--input-type=module','-e',driver,inspect,JSON.stringify(expected)],
    {env:parent,encoding:'utf8',timeout:10000});
  assert.equal(result.status,0);
  const comparisons=JSON.parse(result.stdout) as [string,boolean][];
  assert.deepEqual(comparisons.map(([k])=>k).sort(),Object.keys(expected).sort());
  assert.ok(comparisons.every(([,matched])=>matched));
});
