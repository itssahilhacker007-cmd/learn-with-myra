import { fileURLToPath } from 'node:url';
import path from 'node:path';
import { spawn } from 'node:child_process';
import { MAX_OUTPUT, validateWave } from './policy';
import { ApiFailure } from '../api/errors';
import type { Synthesizer } from './types';
const unavailable=()=>new ApiFailure(503,'CONTENT_UNAVAILABLE','Speech unavailable.');
export class WindowsSpeech implements Synthesizer {
  async speak(text:string,signal:AbortSignal):Promise<Buffer>{
    if(process.platform!=='win32' || !text.trim() || text.length>2000) throw unavailable();
    signal.throwIfAborted();
    const executable=path.join(process.env.SystemRoot!, 'System32','WindowsPowerShell','v1.0','powershell.exe');
    const helper=path.join(typeof __dirname === 'string' ? __dirname : path.dirname(fileURLToPath(import.meta.url)), 'windows-tts.ps1');
    return new Promise((resolve,reject)=>{
      const child=spawn(executable,['-NoProfile','-NonInteractive','-File',helper],{windowsHide:true,stdio:'pipe'});
      let size=0,errors=0,failed=false;
      const chunks:Buffer[]=[];
      const stop=()=>{failed=true;child.kill();};
      signal.addEventListener('abort',stop,{once:true});
      child.stdout.on('data',(b:Buffer)=>{size+=b.length;if(size>MAX_OUTPUT)stop();else if(!failed)chunks.push(b);});
      child.stderr.on('data',(b:Buffer)=>{errors+=b.length;if(errors>4096)stop();});
      child.stdin.on('error',stop);
      child.on('error',()=>{failed=true;});
      child.once('close',code=>{
        signal.removeEventListener('abort',stop);
        if(failed || code!==0 || signal.aborted)return reject(unavailable());
        try{const audio=Buffer.concat(chunks);validateWave(audio,true);resolve(audio);}catch{reject(unavailable());}
      });
      child.stdin.end(text,'utf8');
    });
  }
}
