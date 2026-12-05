import type { TeachingResponse } from '../../shared/education/contracts.v1';
import type { AssessmentProtectionSnapshot } from '../storage/assessmentProtection';
type Entry = {learner:string;session:string;language:string;text:string;expires:number;protection:AssessmentProtectionSnapshot};
export class TurnRegistry {
  private entries=new Map<string,Entry>();
  constructor(private now=Date.now){}
  record(learner:string,r:TeachingResponse,p:AssessmentProtectionSnapshot){
    if(p.activeIds.length || !r.explanation.trim() || r.explanation.length>2000) return;
    this.entries.set(r.turnId,{learner,session:r.sessionId,language:r.responseLanguage,text:r.explanation,
      expires:this.now()+60000,protection:{epoch:p.epoch,activeIds:[]}});
    if(this.entries.size>32)this.entries.delete(this.entries.keys().next().value!);
  }
  get(id:string,learner:string,session:string){
    const e=this.entries.get(id);
    if(e && this.now()>=e.expires){this.entries.delete(id);return;}
    if(e?.learner===learner && e.session===session)return e;
  }
  clear(){this.entries.clear();}
}
