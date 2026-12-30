import React, { useLayoutEffect, useState, useSyncExternalStore } from 'react';
import type { InstructionView } from '../../../shared/education/instruction.v1';
import type { EducationClient } from '../api/educationClient';
import { validMessageText } from '../api/educationClient';
import { AnswerForm } from '../practice/Practice';
import { Classroom, Delivered } from './Classroom';
import { instructionOwner } from './instructionState';
import { TeacherSpace } from './presentation/TeacherSpace';
import { words } from './presentation/presentationContent';
import { canStartOperation, sessionInactive } from './teachingState';

const notices = {
  protected_hold:'Guidance is paused. Finish the open question or activity, then refresh.',
  assessment_recorded:'Answer recorded. Continue when you are ready.',
  issue_expired:'This question has expired.', result_expired:'The previous explanation has expired.',
  content_unavailable:'This material is unavailable.', resource_unavailable:'This resource is unavailable.',
};
const labels = {
  reply:['Reply','उत्तर द्या'], doubt:['Ask a doubt','शंका विचारा'], help:['Help me','मदत करा'],
  explain:['Explain','समजावून सांगा'], check:['Check understanding','समज तपासा'],
  continue:['Continue','पुढे जा'], return:['Return to goal','मूळ उद्दिष्टाकडे चला'], finish:['Finish lesson','धडा पूर्ण करा'],
};

type Props = React.ComponentProps<typeof Classroom> & {client:EducationClient; release:()=>void};
type Owner = ReturnType<typeof instructionOwner>;

function Board({owner,view,previous}: {owner:Owner;view:InstructionView;previous:ReturnType<Owner['snapshot']>['previous']}) {
  const d = view.display;
  switch (d.kind) {
    case 'uninitialized': return <p>{view.controls.includes('start') ? 'Choose a learning goal.' : 'Guided material is not available yet.'}</p>;
    case 'complete': return <p>Lesson complete. Check My Progress for recorded results.</p>;
    case 'notice': return <p role="status">{notices[d.reason]}</p>;
    case 'teaching': return <Delivered response={d.response} heading="MISS. MYRA"/>;
    case 'material': return <>
      <small>{d.trust === 'synthetic' ? 'Synthetic' : 'Verified'} · {d.purpose.replaceAll('_',' ')} · {d.actualLanguage === 'mr' ? 'मराठी' : 'English'}{d.fallback && ' · Language fallback'}</small>
      <p lang={d.actualLanguage}>{d.text}</p>
    </>;
    case 'assessment': return <>
      <h3 dir="auto">{d.question.prompt}</h3>
      <div key={d.question.questionIssueId}><AnswerForm question={d.question} submit={owner.submit} previous={previous}/></div>
    </>;
  }
}

function Lesson({owner,props,tools}: {owner:Owner; props:Props; tools:()=>void}) {
  const {context,session} = props.state;
  const {view,busy,message,retry,previous,ended} = useSyncExternalStore(owner.subscribe,owner.snapshot,owner.snapshot);
  const [draft,setDraft] = useState('');
  const lang = session.requestedLanguage === 'mr' ? 'mr':'en';
  const objectives = context.detail.objectives;
  const goal = objectives.find(o=>o.objectiveId === view?.targetObjectiveId);
  const protectedStep = view?.display.kind === 'assessment' ||
    (view?.display.kind === 'notice' && view.display.reason === 'protected_hold');
  return <section className="myra-class-preview guided">
    <div className="myra-utilities">
      <button onClick={props.back}>← {words.back[lang]}</button>
      {!ended && <button disabled={busy} onClick={()=>owner.refresh()}>Refresh board</button>}
    </div>
    <p className="myra-context">{context.page.subject.label} / {context.page.chapter.label}</p>
    <h1>{context.detail.title}</h1>
    <div className="myra-lesson-layout">
      <article className="myra-board" aria-busy={busy}>
        <h2>{words.board[lang]}</h2>
        {busy && <p role="status">Preparing your lesson…</p>}
        {message && <p role="status" dir="auto">{message}</p>}
        {retry && <button onClick={()=>owner.retry()}>Retry exact request</button>}
        {view && <>
          {goal && !protectedStep && <p className="myra-goal"><strong>{words.goal[lang]}</strong>{goal.description}</p>}
          <Board owner={owner} view={view} previous={previous}/>
          {view.controls.includes('start') && objectives.map(o=><button key={o.objectiveId}
            onClick={()=>owner.send(view,{kind:'start',objectiveId:o.objectiveId})}>{o.description}</button>)}
          {(view.controls.includes('reply') || view.controls.includes('doubt')) &&
            <label>{lang === 'mr' ? 'तुमचे विचार किंवा शंका' : 'Your thoughts or question'}
              <textarea rows={3} maxLength={2000} dir="auto" value={draft} onChange={e=>setDraft(e.target.value)}/>
            </label>}
          <div role="group" aria-label="Lesson actions">{view.controls.map(kind=>{
            if (kind === 'start') return null;
            const writing = kind === 'reply' || kind === 'doubt';
            return <button key={kind} disabled={writing && !validMessageText(draft)}
              onClick={()=>{void owner.send(view,writing ? {kind,text:draft} : {kind}); setDraft('');}}>
              {labels[kind][lang === 'mr' ? 1 : 0]}</button>;
          })}</div>
        </>}
      </article>
      <TeacherSpace lang={lang} artwork="sample" presentation={busy?'preparing':protectedStep?'protected':'neutral'}/>
    </div>
    <div className="classroom-tools">
      {view && !protectedStep && view.display.kind !== 'complete' && <button onClick={tools}>Concepts, hints and audio</button>}
      {props.activities && !busy && view?.display.kind !== 'assessment' && <button onClick={props.activities}>Activities</button>}
      {(ended || view?.display.kind === 'complete' || view?.display.kind === 'uninitialized') &&
        <button onClick={props.release}>Choose another topic or language</button>}
    </div>
  </section>;
}

export function GuidedClassroom(props:Props) {
  const {state,client,teaching,playback} = props;
  const [legacy,setLegacy] = useState(false);
  const [owner,setOwner] = useState<Owner>();
  const operation = useSyncExternalStore(teaching!.subscribe,teaching!.snapshot,teaching!.snapshot);
  const blocked = !canStartOperation(operation);
  useLayoutEffect(()=>{
    if (legacy || blocked) return;
    playback?.stop();
    const active = instructionOwner(state,client,()=>playback?.accessLost());
    setOwner(active);
    void active.refresh();
    return ()=>active.dispose();
  },[legacy,blocked,state,client,playback]);
  if (sessionInactive(operation)) {
    const mr = state.session.requestedLanguage === 'mr';
    return <section className="classroom" lang={mr ? 'mr' : 'en'}>
      <p role="status">{mr ? 'हे सत्र संपले आहे.' : 'This session has ended.'}</p>
      <button type="button" className="primary" onClick={() => {
        if (teaching!.snapshot() === operation) props.release();
      }}>{mr ? 'दुसरा विषय किंवा भाषा निवडा' : 'Choose another topic or language'}</button>
    </section>;
  }
  if (legacy || blocked) return <>
    {!blocked && <button className="secondary" onClick={()=>setLegacy(false)}>Return to guided lesson</button>}
    <Classroom {...props}/>
  </>;
  return owner ? <Lesson owner={owner} props={props} tools={()=>setLegacy(true)}/> : <p role="status">Opening the board…</p>;
}
