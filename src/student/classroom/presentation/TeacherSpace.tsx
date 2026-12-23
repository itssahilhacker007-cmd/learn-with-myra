import React, { useId } from 'react';
import { words, type Language } from './presentationContent';
import { TeacherCharacter, type TeacherPresentation } from './TeacherCharacter';

export function TeacherSpace({ lang, presentation = 'neutral', artwork, children }: {
  lang: Language; presentation?: TeacherPresentation; artwork?: 'sample'; children?: React.ReactNode;
}) {
  const heading = useId();
  if (presentation === 'hidden') return null;
  return <aside className="myra-teacher" lang={lang} aria-labelledby={heading}>
    <h2 id={heading}>{words.teacher[lang]}</h2>
    <TeacherCharacter lang={lang} presentation={presentation} artwork={artwork}/>
    <p>{words.read[lang]}</p>
    {children}
  </aside>;
}
