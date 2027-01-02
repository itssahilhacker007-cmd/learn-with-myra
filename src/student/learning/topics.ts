import { pair, type Lesson } from '../classroom/presentation/presentationContent';

// Grade 5 EVS, printed pages. These are display drafts, never assessment identifiers.
const science = pair('Science','विज्ञान');
const history = pair('History','इतिहास');

// Part One (503000541), chapter 1, pp. 1–2.
export const solar: Lesson = {
  subject: science,
  chapter: pair('Our Earth and Our Solar System','आपली पृथ्वी आणि आपली सूर्यमाला'),
  title: pair('The Sun and the planets','सूर्य आणि ग्रह'),
  objective: pair('Describe how planets move around the Sun.', 'ग्रह सूर्याभोवती कसे फिरतात ते सांगा.'),
  explanation: [pair('The Sun is a star. It gives off its own light. Each planet follows a path around the Sun.',
    'सूर्य हा तारा आहे. त्याला स्वतःचा प्रकाश आहे. प्रत्येक ग्रह सूर्याभोवती ठरावीक मार्गाने फिरतो.')],
  concept: pair('The path of a planet around the Sun is its orbit.', 'ग्रह सूर्याभोवती ज्या मार्गाने फिरतो त्याला त्या ग्रहाची कक्षा म्हणतात.'),
  example: pair('Earth is one of the planets that orbit the Sun.', 'पृथ्वी हा सूर्याभोवती फिरणाऱ्या ग्रहांपैकी एक आहे.'),
  alternative: pair('Imagine tracing the path Earth follows around the Sun. That line would show its orbit.',
    'पृथ्वी सूर्याभोवती ज्या मार्गाने फिरते तो मार्ग रेषेने दाखवला तर ती पृथ्वीची कक्षा दिसेल.'),
  question: pair('How is the Sun different from a planet?', 'सूर्य आणि ग्रह यांच्यात काय फरक आहे?'),
};
export const moon: Lesson = {
  subject: science, chapter: solar.chapter,
  title: pair('The Moon and Earth','चंद्र आणि पृथ्वी'),
  objective: pair('Describe the motion of a satellite.', 'उपग्रहाची गती समजावून सांगा.'),
  explanation: [pair('A satellite moves around a planet. The Moon travels around Earth and receives light from the Sun.',
    'उपग्रह ग्रहाभोवती फिरतो. चंद्र पृथ्वीभोवती फिरतो आणि त्याला सूर्यापासून प्रकाश मिळतो.')],
  concept: pair('The Moon is a satellite of Earth.', 'चंद्र हा पृथ्वीचा उपग्रह आहे.'),
  example: pair('Earth goes around the Sun while the Moon goes around Earth.', 'पृथ्वी सूर्याभोवती फिरते, तर चंद्र पृथ्वीभोवती फिरतो.'),
};

// Part One, chapter 2, pp. 6–7 and 10.
export const motions: Lesson = {
  subject: science, chapter: pair('Motions of the Earth','पृथ्वीच्या गती'),
  title: pair('Rotation and revolution','परिवलन आणि परिभ्रमण'),
  objective: pair('Tell Earth’s two motions apart.', 'पृथ्वीच्या दोन गतींमधील फरक ओळखा.'),
  explanation: [pair('Earth spins on its axis as it travels around the Sun. The spin is called rotation. The journey around the Sun is called revolution.',
    'पृथ्वी सूर्याभोवती फिरताना स्वतःच्या अक्षाभोवतीही फिरते. स्वतःच्या अक्षाभोवती फिरणे म्हणजे परिवलन. सूर्याभोवती फिरणे म्हणजे परिभ्रमण.')],
  points: [
    pair('Rotation causes day and night.', 'परिवलनामुळे दिवस आणि रात्र होतात.'),
    pair('One complete revolution takes one year.', 'एक परिभ्रमण पूर्ण होण्यासाठी एक वर्ष लागते.'),
  ],
  example: pair('A spinning top turns around its own axis, just as Earth does.', 'पृथ्वीप्रमाणेच भोवराही स्वतःच्या अक्षाभोवती फिरतो.'),
};

// Part Two (503000542), chapter 1, pp. 2–5.
export const evidence: Lesson = {
  subject: history, chapter: pair('What is History?', 'इतिहास म्हणजे काय?'),
  title: pair('Evidence about the past','भूतकाळाचे पुरावे'),
  objective: pair('Explain how we learn about past events.', 'भूतकाळातील घटनांची माहिती कशी मिळते ते सांगा.'),
  explanation: [pair('History studies events of the past. Historians compare evidence from different sources and check how reliable it is before putting events in order.',
    'इतिहासात भूतकाळातील घटनांचा अभ्यास करतात. घटनांचा क्रम ठरवण्यापूर्वी इतिहासकार विविध साधनांमधील पुराव्यांची तुलना करून त्यांची विश्वासार्हता तपासतात.')],
  concept: pair('Sources can be material, written or oral.', 'इतिहासाची साधने भौतिक, लिखित किंवा मौखिक असू शकतात.'),
  example: pair('A school’s foundation stone can tell us when its foundation was laid.',
    'शाळेच्या कोनशिलेवरून शाळेचा पाया कधी घातला हे समजू शकते.'),
};

// Part Two, chapter 2, pp. 6–7.
export const time: Lesson = {
  subject: history, chapter: pair('History and the Concept of ‘Time’', 'इतिहास आणि ‘काळ’ ही संकल्पना'),
  title: pair('Timelines and periods','कालरेषा आणि कालखंड'),
  objective: pair('Describe how a timeline orders events.', 'कालरेषेवर घटनांचा क्रम कसा दाखवतात ते सांगा.'),
  explanation: [pair('Time is continuous. We divide it into periods for convenience. A timeline shows events in the order in which they happened.',
    'काळ अखंड असतो. सोयीसाठी आपण त्याचे कालखंड करतो. कालरेषेवर घटना घडल्या त्या क्रमाने दाखवतात.')],
  concept: pair('A century spans 100 years. A millennium spans 1,000 years.', 'शतक म्हणजे १०० वर्षांचा काळ. सहस्रक म्हणजे १००० वर्षांचा काळ.'),
  example: pair('The first century of the Common Era runs from 1 CE to 100 CE.', 'इसवी सनाचे पहिले शतक इ. स. १ ते इ. स. १०० असे आहे.'),
};

export const subjects = [[[solar, moon], [motions]], [[evidence], [time]]] as const;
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
