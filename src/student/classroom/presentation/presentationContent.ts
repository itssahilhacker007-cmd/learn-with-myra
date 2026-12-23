export const pair = (en: string, mr: string) => Object.freeze({ en, mr });
export type Text = ReturnType<typeof pair>;
export type Language = keyof Text;

// Local display copy only. The host supplies both versions of each visible passage.
export interface Lesson {
  readonly subject: Text;
  readonly chapter: Text;
  readonly title: Text;
  readonly objective: Text;
  readonly explanation: readonly Text[];
  readonly points?: readonly Text[];
  readonly concept?: Text;
  readonly example?: Text;
  readonly alternative?: Text;
  readonly question?: Text;
  readonly illustration?: 'shadow';
}

export const panels = Object.freeze(['explanation','example','alternative','question'] as const);
export type Panel = typeof panels[number];

export const messages = Object.freeze({
  initial: pair('Choose a lesson to see it on the board.', 'फळ्यावर पाहण्यासाठी धडा निवडा.'),
  loading: pair('Getting the board ready…', 'फळा तयार होत आहे…'),
  empty: pair('There is no material to display yet.', 'दाखवण्यासाठी अजून मजकूर नाही.'),
  ready: pair('Choose a view to explore this lesson.', 'धडा पाहण्यासाठी खालील पर्याय निवडा.'),
  clarification: pair('Which part needs explaining? Name the idea or step when you ask your teacher.',
    'कोणता भाग समजावून हवा आहे? शिक्षकांना विचारताना कल्पना किंवा पायरी स्पष्ट सांगा.'),
  temporary: pair('The lesson is temporarily unavailable.', 'धडा सध्या उपलब्ध नाही.'),
  recoverable: pair('The material could not be displayed. You can return to the topic and try again later.',
    'मजकूर दाखवता आला नाही. विषयाकडे परत जाऊन नंतर पुन्हा प्रयत्न करू शकता.'),
  terminal: pair('This lesson is no longer available.', 'हा धडा आता उपलब्ध नाही.'),
});
// Presentation conditions only. No transport status, retry policy or answer interpretation.
export type Condition = keyof typeof messages;

export const words = Object.freeze({
  classroom: pair('Classroom','वर्ग'),
  back: pair('Back to topic','विषयाकडे परत जा'),
  language: pair('Display language','स्क्रीनवरील भाषा'),
  preview: pair('Sample lesson · Ungraded preview','नमुना धडा · गुण न देणारे प्रात्यक्षिक'),
  board: pair('Smartboard','स्मार्ट फळा'),
  goal: pair('Learning goal','शिकण्याचे उद्दिष्ट'),
  points: pair('Key points','महत्त्वाचे मुद्दे'),
  concept: pair('Remember','लक्षात ठेवा'),
  views: pair('Lesson views','धड्याचे भाग'),
  explanation: pair('Explanation','स्पष्टीकरण'),
  example: pair('Example','उदाहरण'),
  alternative: pair('Another way','दुसऱ्या प्रकारे समजून घ्या'),
  question: pair('Think about it','विचार करा'),
  reflection: pair('Think quietly or discuss with a teacher. No answer is collected.',
    'मनात विचार करा किंवा शिक्षकांशी चर्चा करा. उत्तर नोंदवले जात नाही.'),
  teacher: pair('MISS. MYRA','मिस मायरा'),
  placeholder: pair('Teacher space · Illustration unavailable','शिक्षिकेसाठी जागा · चित्र उपलब्ध नाही'),
  read: pair('The board works without sound or video.',
    'आवाज किंवा व्हिडिओशिवायही फळा वापरता येतो.'),
  noPicture: pair('Illustration unavailable. Use the written explanation.', 'चित्र उपलब्ध नाही. लिखित स्पष्टीकरण वाचा.'),
  noMedia: pair('No audio or video in this preview.', 'या प्रात्यक्षिकात ध्वनी किंवा व्हिडिओ नाही.'),
  light: pair('Light','प्रकाश'), block: pair('Block','ठोकळा'), shadow: pair('Shadow','सावली'),
  caption: pair('A block stops some of the light. The darker part of the screen behind it is the shadow.',
    'ठोकळा काही प्रकाश अडवतो. त्यामागील पडद्यावरील गडद भाग म्हणजे सावली.'),
});

export const sampleLesson: Lesson = Object.freeze({
  subject: pair('Science','विज्ञान'),
  chapter: pair('Light and shadows','प्रकाश आणि सावल्या'),
  title: pair('How does a shadow form?', 'सावली कशी तयार होते?'),
  objective: pair('Explain how blocking light makes a shadow.', 'प्रकाश अडवल्याने सावली कशी तयार होते हे सांगता येणे.'),
  explanation: Object.freeze([
    pair('Imagine a lamp shining on a white screen. Light travels in straight lines through the air.',
      'एका पांढऱ्या पडद्यावर दिव्याचा प्रकाश पडतो अशी कल्पना करा. हवेतून प्रकाश सरळ रेषेत जातो.'),
    pair('Place a wooden block between them. Less light reaches the part of the screen behind the block, so that part looks darker.',
      'दिवा आणि पडदा यांच्यामध्ये लाकडी ठोकळा ठेवा. ठोकळ्यामागील पडद्याच्या भागावर कमी प्रकाश पडतो. त्यामुळे तो भाग गडद दिसतो.'),
  ]),
  points: Object.freeze([
    pair('A light source shines on an object.', 'प्रकाशस्रोताचा प्रकाश वस्तूवर पडतो.'),
    pair('A surface behind the object shows the shadow.', 'वस्तूमागील पृष्ठभागावर सावली दिसते.'),
  ]),
  concept: pair('An opaque object blocks light from passing through it.', 'अपारदर्शक वस्तूमधून प्रकाश आरपार जात नाही.'),
  example: pair('On a sunny day, a tree blocks some sunlight. Look at the shape of its shadow on the ground.',
    'उन्हात झाड सूर्यप्रकाश अडवते. जमिनीवरील त्याच्या सावलीचा आकार पाहा.'),
  alternative: pair('Picture light as straight paths from the lamp. Trace the paths that reach the screen and those that stop at the block.',
    'दिव्यापासून प्रकाशाचे सरळ मार्ग कल्पनेत आखा. कोणते मार्ग पडद्यापर्यंत जातात आणि कोणते ठोकळ्यापाशी थांबतात ते पाहा.'),
  question: pair('Where would you look for the shadow if the lamp moved to the other side of the block?',
    'दिवा ठोकळ्याच्या दुसऱ्या बाजूला नेला तर तुम्ही सावली कुठे शोधाल?'),
  illustration: 'shadow',
});
