import React, { useId, useState } from 'react';
import { pair, type Text } from '../classroom/presentation/presentationContent';
import { Picker, StudyNotice, type StudyProps } from './Study';
import { material, subjects } from './topics';

// Only prompts and visible choices. No issued questions, answer keys or submission path.
function question(prompt: Text, ...choices: Text[]) { return { prompt, choices }; }
const samples = new Map([
  [subjects[0][0][0], [
    question(pair('What blocks the light between the lamp and screen?', 'दिवा आणि पडदा यांच्यामध्ये प्रकाश कोण अडवतो?'),pair('The block','ठोकळा'),pair('The lamp','दिवा')),
    question(pair('Where does the shadow appear?', 'सावली कुठे दिसते?'),pair('On the lamp','दिव्यावर'),pair('On the screen','पडद्यावर')),
  ]],
  [subjects[0][1][0], [
    question(pair('Which light reaches the Moon?', 'चंद्रावर कोणता प्रकाश पडतो?'),pair('Sunlight','सूर्यप्रकाश'),pair('Light from a torch at home','घरातील विजेरीचा प्रकाश')),
    question(pair('What does the Moon do with some sunlight?', 'चंद्र काही सूर्यप्रकाशाचे काय करतो?'),pair('Reflects it','परावर्तित करतो'),pair('Turns it into sound','ध्वनीत बदलतो')),
  ]],
  [subjects[1][0][0], [
    question(pair('What counts all the equal parts?', 'सर्व समान भागांची संख्या कशाने दाखवतात?'),pair('Numerator','अंश'),pair('Denominator','छेद')),
    question(pair('One of four equal parts is…', 'चार समान भागांपैकी एक भाग म्हणजे…'),pair('One quarter','एक चतुर्थांश'),pair('One half','अर्धा')),
  ]],
  [subjects[1][0][1], [
    question(pair('How many halves make one whole?', 'किती अर्धे भाग मिळून एक पूर्ण होते?'),pair('Two','दोन'),pair('Three','तीन')),
    question(pair('Which split shows halves?', 'कोणत्या विभागणीत अर्धे भाग मिळतात?'),pair('Two unequal parts','दोन असमान भाग'),pair('Two equal parts','दोन समान भाग')),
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
      'Ungraded practice. Choose one option or skip, then review. Nothing is submitted. Changing topics or leaving clears choices.',
      'गुण न देणारा सराव. एक पर्याय निवडा किंवा प्रश्न सोडा. नंतर निवडी तपासा. काहीही पाठवले जात नाही. घटक बदलल्यास किंवा बाहेर पडल्यास निवडी हटतात.')[lang]}</p>
    {availability === 'ready' && <Picker {...props}/>}
    {availability === 'ready' && lesson.illustration === 'shadow' && <p>{pair('Imagine a lamp, a block and a screen in a row.', 'दिवा, ठोकळा आणि पडदा एका रांगेत असल्याची कल्पना करा.')[lang]}</p>}
    <div key={lesson.title.en}><PracticePreview availability={availability} items={items} lang={lang}/></div>
  </>;
}
