import type { Language } from './solarState';

// Local demonstration copy only. Marathi wording is provisional.
function pair(en: string, mr: string): Readonly<Record<Language, string>> {
  return Object.freeze({ en, mr });
}

export const headings = Object.freeze({
  introduction: pair('Introduction', 'ओळख'),
  objective: pair('Learning objective', 'आपण काय शिकणार आहोत?'),
  question: pair('Exploratory question', 'विचार करून पाहा'),
  guidance: pair('Guidance', 'मार्गदर्शन'),
  example: pair('Example', 'उदाहरण'),
  alternative: pair('Alternative explanation', 'दुसऱ्या पद्धतीने समजून घ्या'),
  reflection: pair('Reflection', 'मनन'),
});

export const copy = Object.freeze({
  show: pair('Show guidance', 'मार्गदर्शन दाखवा'),
  previous: pair('Previous guidance', 'मागील मार्गदर्शन'),
  next: pair('Next guidance', 'पुढील मार्गदर्शन'),
  close: pair('Close guidance', 'मार्गदर्शन बंद करा'),
});

export const material = Object.freeze({
  introduction: pair('Explore the objects in this model. You can change your arrangement as you go.',
    'या प्रतिकृतीतील वस्तू पाहा. मांडणी करताना तुम्हाला हवे तसे बदल करता येतील.'),
  objective: pair('Practice making an arrangement and describing what changes when you move an object.',
    'मांडणी करण्याचा आणि एखादी वस्तू हलवल्यावर काय बदलते हे सांगण्याचा सराव करा.'),
  question: pair('What changes in the picture and the list when you move a planet?',
    'ग्रह हलवल्यावर चित्रात आणि यादीत काय बदलते?'),
  guidance: pair('Choose a planet. Find an empty position in the list, select it and use Place planet.',
    'ग्रह निवडा. यादीतील रिकामे स्थान निवडा आणि “ग्रह ठेवा” दाबा.'),
  example: pair('Try moving a planet to another empty position. Use Undo to see your earlier arrangement again.',
    'एखादा ग्रह दुसऱ्या रिकाम्या स्थानी ठेवून पाहा. आधीची मांडणी पाहण्यासाठी “मागील कृती रद्द करा” दाबा.'),
  alternative: pair('You can work from the list. Look for an empty row, then find the same number in the picture.',
    'यादीपासून सुरुवात करा. रिकामी ओळ शोधा आणि मग चित्रात तोच क्रमांक पाहा.'),
  reflection: pair('Look back at your arrangement. What did you notice? No written reply is needed.',
    'तुमची मांडणी पुन्हा पाहा. तुम्हाला काय जाणवले? उत्तर लिहिण्याची गरज नाही.'),
});

export const choices = Object.freeze(['question', 'guidance', 'example', 'alternative', 'reflection'] as const);
export type GuidanceId = typeof choices[number];
