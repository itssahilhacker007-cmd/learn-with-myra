import assert from 'node:assert/strict';
import {test} from 'node:test';
import {validateWave} from '../../education/voice/policy';
import {TurnRegistry} from '../../education/voice/turnRegistry';
import {VoiceLifecycle} from '../../education/voice/types';
import type {TeachingResponse} from '../../shared/education/contracts.v1';
export function wave(rate=16000,samples=1){
 const b=Buffer.alloc(44+samples*2);b.write('RIFF');b.writeUInt32LE(b.length-8,4);b.write('WAVEfmt ',8);
 b.writeUInt32LE(16,16);b.writeUInt16LE(1,20);b.writeUInt16LE(1,22);b.writeUInt32LE(rate,24);
 b.writeUInt32LE(rate*2,28);b.writeUInt16LE(2,32);b.writeUInt16LE(16,34);b.write('data',36);b.writeUInt32LE(samples*2,40);return b;
}
test('WAV parser checks boundaries, encoding, alignment and duplicate chunks',()=>{
 validateWave(wave(16000,160000));
 for(const b of [wave(8000),wave(16000,160001),Buffer.alloc(384*1024+1),wave().subarray(1)])assert.throws(()=>validateWave(b));
 for(const offset of [20,22,28,32,34,40]){const b=wave();b[offset]=7;assert.throws(()=>validateWave(b));}
 const b=Buffer.concat([wave(),wave().subarray(36)]);b.writeUInt32LE(b.length-8,4);assert.throws(()=>validateWave(b));
});
test('registry binds ownership, capacity and exact expiry',()=>{
 let now=0;const registry=new TurnRegistry(()=>now);
 for(let i=0;i<33;i++)registry.record('a',{sessionId:'s',turnId:String(i),responseLanguage:'en',explanation:'hint'} as unknown as TeachingResponse,{epoch:3,activeIds:[]});
 assert.equal(registry.get('0','a','s'),undefined);assert.equal(registry.get('1','b','s'),undefined);
 assert.equal(registry.get('1','a','x'),undefined);assert.equal(registry.get('1','a','s')?.protection.epoch,3);
 now=60000;assert.equal(registry.get('1','a','s'),undefined);
});
test('superseded playback cannot set the character speaking',()=>{
 const l=new VoiceLifecycle();l.begin('one');l.begin('two');assert.equal(l.update('one','speaking'),false);
 assert.ok(l.update('two','interrupted'));assert.equal(l.update('two','speaking'),false);
});
