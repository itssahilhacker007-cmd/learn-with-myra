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
