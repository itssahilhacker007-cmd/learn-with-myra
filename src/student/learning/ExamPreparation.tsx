import React, { useId, useState } from 'react';
import { pair, type Text } from '../classroom/presentation/presentationContent';
import { Picker, StudyNotice, type StudyProps } from './Study';
import { material, solar, moon, motions, evidence, time } from './topics';

// Only prompts and visible choices. No issued questions, answer keys or submission path.
function question(prompt: Text, ...choices: Text[]) { return { prompt, choices }; }
// Draft self-checks based on the same passages as the notes, never textbook test items.
const samples = new Map([
  [solar, [
    question(pair('What is the Sun?', 'सूर्य काय आहे?'),pair('A star','तारा'),pair('A planet','ग्रह')),
    question(pair('What do we call the path of a planet around the Sun?', 'ग्रहाच्या सूर्याभोवती फिरण्याच्या मार्गाला काय म्हणतात?'),pair('Axis','अक्ष'),pair('Orbit','कक्षा')),
  ]],
  [moon, [
    question(pair('Which planet does the Moon go around?', 'चंद्र कोणत्या ग्रहाभोवती फिरतो?'),pair('Earth','पृथ्वी'),pair('Mars','मंगळ')),
    question(pair('Where does the Moon get its light?', 'चंद्राला प्रकाश कुठून मिळतो?'),pair('From itself','स्वतःपासून'),pair('From the Sun','सूर्यापासून')),
  ]],
  [motions, [
    question(pair('Which motion causes day and night?', 'कोणत्या गतीमुळे दिवस आणि रात्र होतात?'),pair('Rotation','परिवलन'),pair('Revolution','परिभ्रमण')),
    question(pair('How long does Earth take to go around the Sun once?', 'पृथ्वीला सूर्याभोवती एक फेरी पूर्ण करण्यास किती वेळ लागतो?'),pair('One day','एक दिवस'),pair('One year','एक वर्ष')),
  ]],
  [evidence, [
    question(pair('What does history study?', 'इतिहासात कशाचा अभ्यास करतात?'),pair('Past events','भूतकाळातील घटना'),pair('Future events','भविष्यातील घटना')),
    question(pair('What should we do with different accounts of an event?', 'एका घटनेची वेगवेगळी वर्णने मिळाल्यास काय करावे?'),pair('Use only the first','फक्त पहिले वर्णन वापरावे'),pair('Compare the details','तपशिलांची तुलना करावी')),
  ]],
  [time, [
    question(pair('How long is a century?', 'एका शतकात किती वर्षे असतात?'),pair('100 years','१०० वर्षे'),pair('1,000 years','१००० वर्षे')),
    question(pair('How are events placed on a timeline?', 'कालरेषेवर घटना कशा मांडतात?'),pair('By time','कालक्रमाने'),pair('By name','नावानुसार')),
  ]],
]);
type Questions = ReturnType<typeof question>[];
type Draft = { page: number; picks: (number | undefined)[] };
export function updateDraft(items: Questions, draft: Draft, action: 'page' | 'pick', value: number): Draft {
  if (!Number.isInteger(value) || value < 0) return draft;
  if (action === 'page') return value <= items.length ? { ...draft, page:value } : draft;
  if (action !== 'pick' || !items[draft.page]?.choices[value]) return draft;
  const picks = [...draft.picks];
  picks[draft.page] = value;
  return { ...draft, picks };
}

function PracticePreview({ items, lang, availability }: Pick<StudyProps,'lang'|'availability'> & { items: Questions }) {
  const name = useId();
  const [draft,set] = useState<Draft>({ page:0, picks:[] });
  const heading = React.useRef<HTMLHeadingElement>(null);
  const moveFocus = React.useRef(false);
  React.useLayoutEffect(() => {
    if (moveFocus.current) heading.current?.focus();
    moveFocus.current = false;
  }, [draft]);
  if (availability !== 'ready') return <StudyNotice lang={lang} availability={availability}/>;
  const { page, picks } = draft;
  const current = items[page];
  function navigate(next: Draft) {
    if (next === draft) return;
    moveFocus.current = true;
    set(next);
  }
  const go = (n: number) => navigate(updateDraft(items,draft,'page',n));
  const review = pair('Review choices','निवडी तपासा')[lang];
  return <section className="myra-board" lang={lang}>
    <h2 ref={heading} tabIndex={-1} aria-describedby={current ? name : undefined}>{current ? pair('Question','प्रश्न')[lang] + ' ' + (page+1) + ' / ' + items.length : review}</h2>
    {current ? <fieldset key={page}><legend id={name}>{current.prompt[lang]}</legend>
      {current.choices.map((option,i) => <label key={i} className="study-choice">
        <input name={name} type="radio" checked={picks[page] === i}
          onChange={() => set(updateDraft(items,draft,'pick',i))}/>{option[lang]}
      </label>)}
    </fieldset> : <ol>{items.map((item,i) => {
      const pick = picks[i];
      return <li key={i}><strong id={name + i}>{item.prompt[lang]}</strong>
        <p>{pick === undefined ? pair('No choice yet','अजून निवड केलेली नाही')[lang] : item.choices[pick][lang]}</p>
        <button type="button" aria-describedby={name + i} onClick={() => go(i)}>{pair('Revisit','पुन्हा पाहा')[lang]} {i+1}</button>
      </li>;
    })}</ol>}
    <div role="group" aria-label={pair('Questions','प्रश्न')[lang]}>
      <button type="button" aria-disabled={!page} onClick={() => { if (page) go(page-1); }}>{pair('Previous','मागील')[lang]}</button>
      {page < items.length-1 && <button type="button" onClick={() => go(page+1)}>{pair('Next','पुढील')[lang]}</button>}
      {current && <button type="button" onClick={() => go(items.length)}>{review}</button>}
      <button type="button" onClick={() => navigate({page:0,picks:[]})}>{pair('Clear choices','निवडी हटवा')[lang]}</button>
    </div>
  </section>;
}

export function ExamPreparation(props: StudyProps) {
  const { lang, selection, availability } = props;
  const lesson = material(selection);
  const items = lesson && samples.get(lesson);
  if (!lesson || !items?.length) return <StudyNotice {...props}/>;
  return <>
    <p className="myra-goal">{pair(
      'Ungraded practice. Draft questions awaiting approval. Choose one option or skip, then review. Nothing is submitted. Changing topics or leaving clears choices.',
      'गुण न देणारा सराव. या प्रश्नांना अद्याप मान्यता मिळालेली नाही. एक पर्याय निवडा किंवा प्रश्न सोडा. नंतर निवडी तपासा. काहीही पाठवले जात नाही. घटक बदलल्यास किंवा बाहेर पडल्यास निवडी हटतात.')[lang]}</p>
    {availability === 'ready' && <Picker {...props}/>}
    <div key={lesson.title.en}><PracticePreview availability={availability} items={items} lang={lang}/></div>
  </>;
}
