import React, { useId, useLayoutEffect, useRef, useState } from 'react';
import { sampleLesson, messages, panels, words, type Condition, type Language, type Lesson, type Panel, type Text } from './presentationContent';
import { VoicePresentation } from './VoicePresentation';
import { TeacherSpace } from './TeacherSpace';
import { Smartboard } from './Smartboard';

interface Props {
  // Keep one immutable display record per supplied lesson revision.
  lesson?: Lesson;
  condition: Condition;
  initialLanguage?: Language;
  previewLabel?: Text;
  sampleTeacher?: boolean;
  onLanguageChange?: (lang: Language) => void;
  back?: () => void;
}

type Selection = Readonly<{ lang: Language; panel: Panel }>;
type Binding = Readonly<Selection & Props>;
type Action = ['language', Language] | ['view', Panel] | ['back'];

function bilingual(value?: Text) {
  return !!value && typeof value.en === 'string' && !!value.en.trim() &&
    typeof value.mr === 'string' && !!value.mr.trim();
}

function denseBilingual(values: readonly Text[]) {
  if (!Array.isArray(values)) return false;
  for (let i = 0; i < values.length; i++) {
    if (!Object.hasOwn(values, i) || !bilingual(values[i])) return false;
  }
  return true;
}

export function displayCondition({ condition, lesson }: Props): Condition {
  if (typeof condition !== 'string' || !Object.hasOwn(messages,condition)) return 'terminal';
  if (condition !== 'ready') return condition;
  if (!lesson || !denseBilingual(lesson.explanation) || lesson.explanation.length === 0) return 'empty';
  if (![lesson.subject,lesson.chapter,lesson.title,lesson.objective].every(bilingual) ||
    (lesson.points !== undefined && !denseBilingual(lesson.points)) ||
    (lesson.concept !== undefined && !bilingual(lesson.concept))) return 'empty';
  return 'ready';
}

function available(lesson: Lesson, panel: Panel) {
  return panels.includes(panel) && (panel === 'explanation' || bilingual(lesson[panel]));
}

// No command dispatch. A view can only reveal text already present in this record.
export function displayControls(binding: Binding, committed: React.RefObject<Binding | null>,
  change: (selection: Selection) => void) {
  return (...args: Action) => {
    const [kind,value] = args;
    if (committed.current !== binding || args.length !== (kind === 'back' ? 1 : 2)) return false;
    const { lang, panel, lesson, back } = binding;
    if (kind === 'back') {
      if (typeof back !== 'function') return false;
      back();
      return true;
    }
    let next: Selection;
    if (kind === 'language' && (value === 'en' || value === 'mr') && value !== lang) {
      next = { lang:value, panel };
    } else if (kind === 'view' && lesson && displayCondition(binding) === 'ready' &&
      value !== panel && available(lesson,value)) {
      next = { lang, panel:value };
    } else return false;
    committed.current = null;
    change(next);
    return true;
  };
}

export function ClassroomPresentation(props: Props) {
  const { lesson, back } = props;
  const condition = displayCondition(props);
  const title = useId();
  const [display,setDisplay] = useState<Selection & Pick<Props,'lesson' | 'condition'>>(() => ({
    lesson, condition, lang: props.initialLanguage === 'mr' ? 'mr' : 'en', panel: 'explanation',
  }));
  // Forget the previous panel on replacement, even if the new text looks identical.
  const replaced = display.lesson !== lesson || display.condition !== condition;
  const panel = replaced ? 'explanation' : display.panel;
  const lang = display.lang;
  if (replaced) setDisplay({ lang, panel, lesson, condition });
  const binding = { lesson, condition, lang, panel, back };
  const committed = useRef<Binding | null>(null);
  useLayoutEffect(() => {
    committed.current = binding;
    return () => { committed.current = null; };
  }, [binding]);
  const act = displayControls(binding,committed,next => {
    setDisplay({ ...next, lesson, condition });
    if (next.lang !== lang) props.onLanguageChange?.(next.lang);
  });
  const visible = condition === 'ready' ? lesson : undefined;
  const error = condition === 'recoverable' || condition === 'terminal';
  return <section className="myra-class-preview" aria-labelledby={title} lang={lang}>
    <header>
      <div className="myra-utilities">
        {typeof back === 'function' && <button type="button" onClick={() => act('back')}>
          <span aria-hidden="true">← </span>{words.back[lang]}
        </button>}
        <div role="group" aria-label={words.language[lang]}>
          {(['en','mr'] as const).map(code => <button type="button" key={code} lang={code}
            aria-pressed={code === lang} onClick={() => act('language',code)}>
            {code === 'en' ? 'English' : 'मराठी'}
          </button>)}
        </div>
      </div>
      <p className="myra-sample">{(props.previewLabel ?? words.preview)[lang]}</p>
      {visible && <p className="myra-context">{visible.subject[lang]} / {visible.chapter[lang]}</p>}
      <h1 id={title} tabIndex={-1} data-heading="">{visible ? visible.title[lang] : words.classroom[lang]}</h1>
    </header>
    <div className="myra-lesson-layout">
      <div>
        <div className={visible ? 'myra-info' : 'myra-board'}>
          {!visible && <h2>{words.board[lang]}</h2>}
          <p role={error ? 'alert' : 'status'} aria-atomic="true">{messages[condition][lang]}</p>
          {condition === 'loading' && <progress aria-label={messages.loading[lang]}/>}
        </div>
        <div aria-busy={condition === 'loading'}>
          {visible && <>
            <div role="group" aria-label={words.views[lang]} className="myra-views">
              {panels.filter(key => available(visible,key)).map(key =>
                <button type="button" key={key} aria-pressed={key === panel} onClick={() => act('view',key)}>
                  {words[key][lang]}
                </button>)}
            </div>
            <Smartboard lesson={visible} lang={lang} panel={panel}/>
          </>}
        </div>
      </div>
      <TeacherSpace lang={lang} artwork={visible && (props.sampleTeacher || visible === sampleLesson) ? 'sample' : undefined}
        presentation={condition === 'loading' ? 'preparing' : visible ? 'neutral' : 'unavailable'}>
        <VoicePresentation lang={lang}/>
      </TeacherSpace>
    </div>
  </section>;
}
