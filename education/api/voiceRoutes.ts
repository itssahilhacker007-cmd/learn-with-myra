import express,{Router,type Request} from 'express';
import { getOwnedSession } from '../storage/sessionRepo';
import { assessmentProtectionSnapshot,sameProtectionSnapshot } from '../storage/assessmentProtection';
import { writeTransaction } from '../storage/transaction';
import { learnerFor,resolveLearner } from './context';
import { fail } from './errors';
import { sessionId,query,language } from './validation';
import type { EducationApiServices } from './types';
import type { Recognizer,Synthesizer } from '../voice/types';
import { VoiceRuntime } from '../voice/orchestrator';
import { TurnRegistry } from '../voice/turnRegistry';
import { MAX_INPUT,validateWave } from '../voice/policy';
import { checkedPreview } from '../voice/language';

export interface VoiceServices {runtime:VoiceRuntime; turns:TurnRegistry; stt?:Recognizer; tts:Synthesizer}
export function voiceRoutes(s:EducationApiServices,v:VoiceServices){
  const router=Router();
  function active(req:Request){
    const id=sessionId(req.params.sessionId), learner=learnerFor(req);
    const session=getOwnedSession(s.db,learner,id);
    if(session.state!=='active'||session.expiresAtMs<=s.clock())fail(409,'SESSION_NOT_ACTIVE','Session inactive.');
    return {learner,id};
  }
  for(const kind of ['transcriptions','speech'] as const){
    const binary=kind==='transcriptions';
    router.post('/sessions/:sessionId/voice/'+kind,resolveLearner(s),(req,_res,next)=>{
      try{
        active(req);query(req,[]);
        if((req.headers['content-encoding']??'identity')!=='identity' ||
          !(binary ? req.headers['content-type']==='audio/wav' : req.is('application/json')))
          fail(415,'INVALID_REQUEST','Unsupported voice format.');
        next();
      }catch(e){next(e);}
    },binary?express.raw({type:'audio/wav',limit:MAX_INPUT,inflate:false}):express.json({limit:'1kb',inflate:false}),
    async(req,res,next)=>{
      const owner=new AbortController(),stop=()=>owner.abort();
      res.once('close',stop);
      try{
        const {learner,id}=active(req);
        if(binary){
          const lang=language(req.headers['x-myra-input-language']);
          validateWave(req.body);
          if(!v.stt)fail(503,'SERVICE_UNAVAILABLE','Recognition unavailable.');
          const result=await v.runtime.run(owner.signal,signal=>v.stt!.recognize(req.body,lang,signal));
          active(req);owner.signal.throwIfAborted();
          res.json({...checkedPreview(result),requestedLanguage:lang,simulated:v.stt!.simulated,confirmationRequired:true});
        }else{
          const turn=req.body?.turnId;
          if(Object.keys(req.body??{}).length!==1 || typeof turn!=='string' ||
            !/^turn:[a-f0-9]{8}(?:-[a-f0-9]{4}){3}-[a-f0-9]{12}$/i.test(turn))fail(400,'INVALID_REQUEST','Invalid turn.');
          const authorize=()=>writeTransaction(s.db,()=>{
            active(req);
            const entry=v.turns.get(turn,learner.learnerId,id);
            const current=assessmentProtectionSnapshot(s.db,learner,s.clock());
            if(!entry || entry.language!=='en' || current.activeIds.length || !sameProtectionSnapshot(entry.protection,current))
              return fail(503,'CONTENT_UNAVAILABLE','Speech unavailable.');
            return entry;
          });
          const entry=authorize();
          const wav=await v.runtime.run(owner.signal,signal=>v.tts.speak(entry.text,signal));
          validateWave(wav,true);owner.signal.throwIfAborted();
          if(authorize()!==entry)fail(503,'CONTENT_UNAVAILABLE','Speech unavailable.');
          res.set({'Content-Language':'en-US','Cache-Control':'no-store','Content-Type':'audio/wav'}).send(wav);
        }
      }catch(e){next(e);}finally{res.off('close',stop);}
    });
  }
  return router;
}
