import { moonGeometry } from './moonGeometry';

const pair = (en: string, mr: string) => Object.freeze({ en, mr });
export type Language = keyof ReturnType<typeof pair>;
export const prompts = Object.freeze(['question', 'guide', 'example', 'another', 'reflect'] as const);
export type Prompt = typeof prompts[number];

export const labels = Object.freeze({
  title: pair('Moon Mission', 'चंद्र मोहीम'),
  intro: pair('Welcome, explorer! Follow the Moon, our natural satellite, around Earth.',
    'चला, पृथ्वीचा नैसर्गिक उपग्रह असलेल्या चंद्रासोबत पृथ्वीभोवती फिरूया!'),
  goal: pair('Compare the bright part we see from Earth. Use Next or Previous to move one step.',
    'पृथ्वीवरून दिसणाऱ्या उजळ भागाची तुलना करा. एक पाऊल जाण्यासाठी पुढचे किंवा मागचे स्थान निवडा.'),
  model: pair('This model is not to scale. The eight steps show angles, not dates or equal times. The real orbit is tilted. We leave out eclipses.',
    'या चित्रातील आकार आणि अंतरे प्रमाणात नाहीत. आठ टप्पे कोन दाखवतात, तारखा किंवा समान कालावधी नाहीत. खरी कक्षा कललेली आहे. येथे ग्रहणे दाखवलेली नाहीत.'),
  orbit: pair('Around Earth', 'पृथ्वीभोवती'),
  earth: pair('Earth', 'पृथ्वी'),
  sun: pair('Sunlight', 'सूर्यप्रकाश'),
  moon: pair('Moon', 'चंद्र'),
  rays: pair('Light comes from the right. About half of the Moon always gets sunlight. The numbered path runs counterclockwise.',
    'प्रकाश उजवीकडून येतो. चंद्राचा सुमारे अर्धा भाग नेहमी सूर्यप्रकाशात असतो. क्रमांक घड्याळाच्या काट्यांच्या उलट दिशेने वाढतात.'),
  disk: pair('View from Earth', 'पृथ्वीवरून दिसणारा चंद्र'),
  view: pair('We see the Moon because sunlight reflects off its surface and reaches our eyes. ' +
    'North is up here. Your view may be tilted. We see different amounts of the sunlit half as the Moon moves. Earth’s shadow does not cause these phases.',
    'सूर्याचा प्रकाश चंद्राच्या पृष्ठभागावरून परावर्तित होऊन आपल्या डोळ्यांपर्यंत पोहोचतो. त्यामुळे आपल्याला चंद्र दिसतो. ' +
    'येथे उत्तर दिशा वर आहे. तुम्हाला चंद्र वेगळ्या कोनातून दिसू शकतो. चंद्र फिरताना त्याच्या उजळ अर्ध्या भागापैकी आपल्याला कधी कमी तर कधी जास्त भाग दिसतो. या कला पृथ्वीच्या सावलीमुळे होत नाहीत.'),
  cycle: pair('Explore the orbit · After 8 we return to 1', 'कक्षा पाहा · ८ नंतर पुन्हा १'),
  previous: pair('Previous position', 'मागचे स्थान'),
  next: pair('Next position', 'पुढचे स्थान'),
  reset: pair('Reset exploration', 'पुन्हा सुरुवात करा'),
  help: pair('Curious? Choose a prompt', 'आणखी जाणून घ्यायचे आहे? एक पर्याय निवडा'),
  question: pair('Wonder', 'विचार करा'),
  guide: pair('Guide me', 'मार्गदर्शन'),
  example: pair('Example', 'उदाहरण'),
  another: pair('Another way', 'दुसरी कल्पना'),
  reflect: pair('Reflect', 'मागे वळून पाहा'),
  close: pair('Close prompt', 'सूचना बंद करा'),
});

export const guidance = Object.freeze({
  question: pair('Does the Moon always look the same from Earth?', 'पृथ्वीवरून चंद्र नेहमी सारखाच दिसतो का?'),
  guide: pair('Move one step at a time. Watch the edge between light and dark.',
    'एकावेळी एकच पाऊल पुढे जा. उजळ आणि गडद भागांमधली रेषा पाहा.'),
  example: pair('Compare the bright shapes at positions 3 and 5.', 'स्थान ३ आणि ५ येथील उजळ आकारांची तुलना करा.'),
  another: pair('Imagine a ball lit by a lamp. Walk around it. How much of its bright side can you see?',
    'दिव्याच्या प्रकाशात एक चेंडू आहे असे समजा. त्याच्याभोवती फिरा. त्याचा किती उजळ भाग दिसतो?'),
  reflect: pair('As the Moon moved, what changed? What stayed the same?', 'चंद्र फिरताना काय बदलले? काय तसेच राहिले?'),
});

const phases = [
  pair('New Moon', 'अमावस्या'), pair('Waxing Crescent', 'वाढती चंद्रकोर'),
  pair('First Quarter', 'प्रथम चतुर्थांश'), pair('Waxing Gibbous', 'वाढता बहुकलाचंद्र'),
  pair('Full Moon', 'पौर्णिमा'), pair('Waning Gibbous', 'घटता बहुकलाचंद्र'),
  pair('Last Quarter', 'अंतिम चतुर्थांश'), pair('Waning Crescent', 'घटती चंद्रकोर'),
];
const directions = [
  pair('right, toward the Sun', 'उजवीकडे, सूर्याकडे'), pair('upper right', 'वर उजवीकडे'),
  pair('above', 'वर'), pair('upper left', 'वर डावीकडे'),
  pair('left, away from the Sun', 'डावीकडे, सूर्याच्या विरुद्ध बाजूला'), pair('lower left', 'खाली डावीकडे'),
  pair('below', 'खाली'), pair('lower right', 'खाली उजवीकडे'),
];
const observations = [
  pair('We cannot see the sunlit side.', 'उजळ बाजू दिसत नाही.'),
  pair('A thin crescent grows on the right.', 'उजवीकडे बारीक कोर वाढते.'),
  pair('The right half is bright and growing.', 'उजवा अर्धा भाग उजळ आहे. उजळ भाग वाढतो आहे.'),
  pair('More than half is bright and growing from the right.', 'उजवीकडून वाढणारा उजळ भाग अर्ध्यापेक्षा मोठा आहे.'),
  pair('The whole disk looks bright.', 'संपूर्ण चंद्रबिंब उजळ दिसते.'),
  pair('More than half is bright. The light retreats toward the left.', 'अर्ध्यापेक्षा जास्त भाग उजळ आहे. उजळ भाग डावीकडे कमी होत जातो.'),
  pair('The left half is bright and shrinking.', 'डावा अर्धा भाग उजळ आहे. उजळ भाग घटतो आहे.'),
  pair('A thin crescent shrinks on the left.', 'डावीकडे बारीक कोर घटते.'),
];

export function reading(position: number, lang: Language) {
  const percent = Math.round(moonGeometry(position).fraction * 100);
  const i = position - 1;
  return {
    phase: phases[i][lang],
    location: lang === 'en' ? 'Moon relative to Earth — ' + directions[i].en : 'पृथ्वीच्या तुलनेत चंद्र — ' + directions[i].mr,
    step: lang === 'en' ? 'Position ' + position + ' of 8' : 'स्थान ' + position + ' / 8',
    observation: observations[i][lang],
    amount: lang === 'en' ? 'Visible disk lit ≈ ' + percent + '%' : 'दिसणाऱ्या चंद्रबिंबाचा उजळ भाग ≈ ' + percent + '%',
  };
}

export const marathiShell = {
  labels: { enter: 'सुरू करा', pause: 'थांबा', resume: 'पुढे सुरू ठेवा', complete: 'मोहीम पूर्ण करा',
    exit: 'बाहेर पडा', content: 'चंद्राचे निरीक्षण', guidance: 'मार्गदर्शन' },
  statusText: { unavailable: 'मोहीम उपलब्ध नाही.', ready: 'मोहिमेसाठी तयार.', loading: 'तयारी सुरू आहे.',
    active: 'मोहीम सुरू आहे.', paused: 'मोहीम थांबवली आहे.', completing: 'मोहीम पूर्ण होत आहे.',
    completed: 'तुम्ही ही मोहीम पूर्ण केली.', disposed: 'मोहीम बंद केली आहे.' },
};
