import { ApiFailure,fail } from '../api/errors';
export class VoiceRuntime {
  private active?:AbortController;
  private pending?:Promise<unknown>;
  private stopped=false;
  constructor(private deadline=20000){}
  async run<T>(owner:AbortSignal,work:(signal:AbortSignal)=>Promise<T>):Promise<T>{
    if(this.stopped || owner.aborted)fail(503,'SERVICE_UNAVAILABLE','Voice unavailable.');
    if(this.active)fail(409,'BUSY','Voice is busy.');
    const c=this.active=new AbortController();
    const stop=()=>c.abort(new ApiFailure(409,'BUSY','Voice operation cancelled.'));
    owner.addEventListener('abort',stop,{once:true});
    const timer=setTimeout(()=>c.abort(new ApiFailure(504,'TIMEOUT','Voice operation timed out.')),this.deadline);
    const aborted=new Promise<never>((_,reject)=>c.signal.addEventListener('abort',()=>reject(c.signal.reason),{once:true}));
    const task=Promise.resolve().then(()=>{c.signal.throwIfAborted();return work(c.signal);});
    this.pending=task.finally(()=>{this.active=undefined;this.pending=undefined;});
    try{return await Promise.race([this.pending as Promise<T>,aborted]);}
    finally{clearTimeout(timer);owner.removeEventListener('abort',stop);}
  }
  async close(){this.stopped=true;this.active?.abort();await this.pending?.catch(()=>{});}
}
