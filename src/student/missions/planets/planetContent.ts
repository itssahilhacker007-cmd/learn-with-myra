import { pair } from './planetInventory';

export const prompts = Object.freeze(['question', 'guide', 'example', 'another', 'reflect'] as const);
export type Prompt = typeof prompts[number];
export const guidance = Object.freeze({
  question: pair('Are all planets the same size? Are they made of the same materials?', 'सर्व ग्रह सारख्याच आकाराचे आहेत का? ते एकाच प्रकारच्या पदार्थांनी बनले आहेत का?'),
  guide: pair('Choose a planet and read about its features.', 'एक ग्रह निवडा आणि त्याची वैशिष्ट्ये वाचा.'),
  example: pair('Compare Earth and Jupiter. How do their diameters differ?', 'पृथ्वी आणि गुरू यांची तुलना करा. त्यांच्या व्यासांत काय फरक दिसतो?'),
  another: pair('Imagine measuring two balls with the same ruler.', 'एकाच पट्टीने दोन चेंडू मोजत आहात अशी कल्पना करा.'),
  reflect: pair('What differences did you notice between rocky planets and giant planets?', 'खडकाळ ग्रह आणि महाग्रह यांच्यात कोणते फरक दिसले?'),
});

export const labels = Object.freeze({
  title: pair('Planet Exploration', 'ग्रहांचा शोध'),
  intro: pair('Explore the eight planets that travel around our Sun.', 'चला, सूर्याभोवती फिरणारे आठ ग्रह पाहूया.'),
  goal: pair('Look for similarities and differences in size, material and motion.', 'आकार, पदार्थ आणि हालचाल यांतील साम्य आणि फरक शोधा.'),
  instructions: pair('Choose a planet to inspect it. Add two different planets to compare them.', 'माहिती पाहण्यासाठी ग्रह निवडा. तुलना करण्यासाठी दोन वेगवेगळे ग्रह निवडून जोडा.'),
  model: pair('The cards and close-ups are enlarged for easy viewing. They do not show relative sizes or real distances. Only the comparison uses approximate diameter ratios.',
    'नीट दिसण्यासाठी चित्रे मोठी केली आहेत. त्यांतील आकार आणि अंतरे खऱ्या प्रमाणात नाहीत. फक्त तुलनेत व्यासांचे अंदाजे गुणोत्तर वापरले आहे.'),
  order: pair('Average distance from the Sun · nearest first', 'सूर्यापासूनचे सरासरी अंतर · जवळच्या ग्रहापासून सुरुवात'),
  position: pair('Order from the Sun', 'सूर्यापासून क्रमांक'),
  detail: pair('Enlarged illustration', 'मोठे करून दाखवलेले चित्र'),
  light: pair('Stars make their own visible light. Planets do not shine like stars. We see them mainly because they reflect sunlight.',
    'तारे स्वतःचा दृश्य प्रकाश निर्माण करतात. ग्रह ताऱ्यांप्रमाणे स्वतः प्रकाश निर्माण करत नाहीत. ते मुख्यतः सूर्यप्रकाश परावर्तित करतात म्हणून दिसतात.'),
  kinds: pair('Rocky planets have solid surfaces. Gas giants are mostly gas. Ice giants contain materials such as water and methane deep inside. They are not solid balls of frozen water.',
    'खडकाळ ग्रहांना घन पृष्ठभाग असतो. वायुरूप महाग्रह मुख्यतः वायूंनी बनलेले असतात. हिम महाग्रहांच्या आत खोलवर पाणी आणि मिथेन यांसारखे पदार्थ असतात. हे ग्रह म्हणजे गोठलेल्या पाण्याचे घन गोळे नाहीत.'),
  motion: pair('Two ways planets move', 'ग्रहांच्या दोन हालचाली'),
  spin: pair('Rotation means spinning around an axis, an imaginary line through the planet.', 'परिवलन म्हणजे ग्रहाचे स्वतःच्या अक्षाभोवती फिरणे. अक्ष म्हणजे ग्रहातून जाणारी काल्पनिक रेषा.'),
  orbit: pair('Revolution means travelling around another body. Planets travel around the Sun. Spin directions can differ. Planets take different times to spin once and to complete an orbit.',
    'परिभ्रमण म्हणजे दुसऱ्या खगोलीय वस्तूभोवती फिरणे. ग्रह सूर्याभोवती फिरतात. स्वतःभोवती फिरण्याची दिशा वेगळी असू शकते. एक परिवलन आणि एक परिभ्रमण पूर्ण करण्यासाठी वेगवेगळ्या ग्रहांना वेगवेगळा वेळ लागतो.'),
  scale: pair('Same scale · Approximate body diameters, excluding rings. Earth = 1. A diameter goes across the centre from one edge to the other.',
    'समान प्रमाण · कडी वगळून ग्रहांचे अंदाजे व्यास. पृथ्वी = 1. एका कडेपासून मध्यातून दुसऱ्या कडेपर्यंतचे अंतर म्हणजे व्यास.'),
  diameter: pair('Diameter in Earth diameters', 'पृथ्वीच्या व्यासाच्या तुलनेत व्यास'),
  clear: pair('Clear selection', 'निवड रद्द करा'),
  reset: pair('Reset exploration', 'पुन्हा सुरुवात करा'),
  compare: pair('Compare two planets', 'दोन ग्रहांची तुलना करा'),
  add: pair('Add to comparison', 'तुलनेसाठी जोडा'),
  full: pair('Both spaces are full. Remove one before adding another.', 'दोन्ही जागा भरल्या आहेत. दुसरा ग्रह जोडण्यापूर्वी एक ग्रह काढा.'),
  included: pair('Already in comparison', 'तुलनेसाठी आधीच जोडले आहे'),
  remove: pair('Remove', 'काढा'),
  clearPair: pair('Clear comparison', 'तुलना रिकामी करा'),
  empty: pair('Open space', 'रिकामी जागा'),
  count: pair('In comparison', 'तुलनेसाठी निवडलेले'),
  none: pair('Choose a planet above.', 'वरचा ग्रह निवडा.'),
  help: pair('Choose a thought starter', 'विचार करण्यासाठी पर्याय निवडा'),
  question: pair('Wonder', 'विचार करा'), guide: pair('Guide me', 'मार्गदर्शन'),
  example: pair('Example', 'उदाहरण'), another: pair('Another way', 'दुसरी कल्पना'),
  reflect: pair('Reflect', 'मागे वळून पाहा'), close: pair('Close prompt', 'सूचना बंद करा'),
});

export const marathiShell = {
  labels: { enter: 'सुरू करा', pause: 'थांबा', resume: 'पुढे सुरू ठेवा', complete: 'मोहीम पूर्ण करा',
    exit: 'बाहेर पडा', content: 'ग्रहांचे निरीक्षण', guidance: 'मार्गदर्शन' },
  statusText: { unavailable: 'मोहीम उपलब्ध नाही.', ready: 'मोहिमेसाठी तयार.', loading: 'तयारी सुरू आहे.',
    active: 'मोहीम सुरू आहे.', paused: 'मोहीम थांबवली आहे.', completing: 'मोहीम पूर्ण होत आहे.',
    completed: 'तुम्ही ही मोहीम पूर्ण केली.', disposed: 'मोहीम बंद केली आहे.' },
};
