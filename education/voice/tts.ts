import { userInfo } from 'node:os';
import { statSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import path from 'node:path';
import { spawn } from 'node:child_process';
import { MAX_OUTPUT, validateWave } from './policy';
import { ApiFailure } from '../api/errors';
import type { Synthesizer } from './types';
const unavailable=()=>new ApiFailure(503,'CONTENT_UNAVAILABLE','Speech unavailable.');
// libuv fills omitted Windows "required_vars" from the parent environment.
export function speechEnvironment(parent: NodeJS.ProcessEnv = process.env): NodeJS.ProcessEnv {
  const keys = Object.keys(parent).filter(key => key.toUpperCase() === 'SYSTEMROOT');
  const root = keys.length === 1 ? parent[keys[0]] : undefined;
  if (!root || !/^[a-z]:\\/i.test(root) || path.win32.normalize(root) !== root ||
      /[;\x00-\x1f]/.test(root) || process.permission) throw unavailable();
  let profile: string;
  try {
    profile = userInfo().homedir;
    if (!profile || !path.win32.isAbsolute(profile) || !statSync(profile).isDirectory()) throw unavailable();
    const actual = statSync(root, { bigint: true });
    const system = statSync(String.raw`\\?\GLOBALROOT\SystemRoot`, { bigint: true });
    if (!actual.isDirectory() || actual.ino === 0n || actual.ino !== system.ino || actual.dev !== system.dev)
      throw unavailable();
  } catch { throw unavailable(); }
  const env: NodeJS.ProcessEnv = Object.assign(Object.create(null), {
    SystemRoot: root, WINDIR: root, SYSTEMDRIVE: root.slice(0, 2),
    PATH: path.win32.join(root, 'System32'),
    HOMEDRIVE: '', HOMEPATH: '', LOGONSERVER: '', TEMP: '',
    USERDOMAIN: '', USERNAME: '', USERPROFILE: profile,
  });
  // Node copies its coverage setting unless an own property suppresses it.
  Object.defineProperty(env, 'NODE_V8_COVERAGE', { value: undefined });
  return env;
}
export class WindowsSpeech implements Synthesizer {
  async speak(text:string,signal:AbortSignal):Promise<Buffer>{
    if(process.platform!=='win32' || !text.trim() || text.length>2000) throw unavailable();
    signal.throwIfAborted();
    const env = speechEnvironment();
    const executable=path.join(env.SystemRoot!, 'System32','WindowsPowerShell','v1.0','powershell.exe');
    const helper=path.join(typeof __dirname === 'string' ? __dirname : path.dirname(fileURLToPath(import.meta.url)), 'windows-tts.ps1');
    return new Promise((resolve,reject)=>{
      const child=spawn(executable,['-NoProfile','-NonInteractive','-File',helper],{env,cwd:env.SystemRoot,windowsHide:true,stdio:'pipe'});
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
