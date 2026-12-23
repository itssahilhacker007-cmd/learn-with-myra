import { pair, sampleLesson, type Lesson } from '../classroom/presentation/presentationContent';

const moon: Lesson = {
  subject: sampleLesson.subject,
  chapter: pair('The night sky','रात्रीचे आकाश'),
  title: pair('Why does the Moon shine?', 'चंद्र का चमकतो?'),
  objective: pair('Trace the path of sunlight.', 'सूर्यप्रकाशाचा मार्ग ओळखा.'),
  explanation: [pair('Sunlight falls on the Moon. Some of it reflects towards Earth and reaches our eyes.',
    'चंद्रावर सूर्यप्रकाश पडतो. त्यातील काही प्रकाश परावर्तित होऊन पृथ्वीच्या दिशेने येतो आणि आपल्या डोळ्यांपर्यंत पोहोचतो.')],
  concept: pair('The Moon reflects sunlight.', 'चंद्र सूर्यप्रकाश परावर्तित करतो.'),
  example: pair('A white ball in a torch beam also reflects light.', 'विजेरीच्या प्रकाशातील पांढरा चेंडूही प्रकाश परावर्तित करतो.'),
};
const fractions: Lesson = {
  subject: pair('Mathematics','गणित'), chapter: pair('Fractions','अपूर्णांक'),
  title: pair('Equal parts','समान भाग'),
  objective: pair('Describe a fraction of a whole.', 'पूर्ण वस्तूचा भाग अपूर्णांकात सांगा.'),
  explanation: [pair('Divide a whole into equal parts. The denominator counts all the parts. The numerator counts the parts you select.',
    'पूर्ण वस्तूचे समान भाग करा. छेद एकूण भागांची संख्या दाखवतो. अंश निवडलेल्या भागांची संख्या दाखवतो.')],
  concept: pair('Check that the parts are equal.', 'सर्व भाग समान आहेत का ते पाहा.'),
  example: pair('Fold a strip into four equal parts. Colour one part to show 1/4.',
    'पट्टीचे चार समान भाग करा. १/४ दाखवण्यासाठी एक भाग रंगवा.'),
};
const halves: Lesson = {
  ...fractions, title: pair('One half','अर्धा भाग'),
  explanation: [pair('One half is one of two equal parts of a whole.', 'पूर्ण वस्तूच्या दोन समान भागांपैकी एक भाग म्हणजे अर्धा भाग.')],
  example: pair('Fold a square along a diagonal. Each triangle covers half the square.',
    'चौरसाला कर्णावर घडी घाला. प्रत्येक त्रिकोण चौरसाचा अर्धा भाग व्यापतो.'),
};

// Local sample order only. No curriculum identifiers or learner records.
export const subjects = [[[sampleLesson], [moon]], [[fractions, halves]]] as const;
export const first = { subject: 0, chapter: 0, topic: 0 };
export type Selection = typeof first;
export type Availability = 'ready' | 'loading' | 'empty' | 'unavailable';
export function material({ subject, chapter, topic }: Selection): Lesson | undefined {
  return subjects[subject]?.[chapter]?.[topic];
}
export function select(current: Selection, level: keyof Selection, index: number) {
  if (!Number.isSafeInteger(index) || index < 0 || current[level] === index) return current;
  const next = level === 'subject' ? { ...first, subject:index }
    : level === 'chapter' ? { ...current, chapter:index, topic:0 } : { ...current, topic:index };
  return material(next) ? next : current;
}
