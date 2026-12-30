import { bench, projection } from './lightGeometry';

export type Language = 'en' | 'mr';
const pair = (en: string, mr: string) => Object.freeze({ en, mr });
export const prompts = Object.freeze(['question', 'guide', 'example', 'another', 'reflect'] as const);
export type Prompt = typeof prompts[number];

export const labels = Object.freeze({
  question: pair('Explore', 'शोध घेऊया'),
  guide: pair('Try a step', 'एक पाऊल पुढे'),
  example: pair('Example', 'उदाहरण'),
  another: pair('Another way to imagine it', 'असा विचार करा'),
  reflect: pair('Reflect', 'विचार करा'),
  close: pair('Close guidance', 'मार्गदर्शन बंद करा'),
  light: pair('Light source', 'प्रकाशस्रोत'),
  object: pair('Opaque object', 'अपारदर्शक वस्तू'),
  screen: pair('Screen', 'पडदा'),
  shadow: pair('Shadow', 'सावली'),
  position: pair('Object position', 'वस्तूचे स्थान'),
  left: pair('Move toward the light', 'प्रकाशाकडे सरकवा'),
  right: pair('Move toward the screen', 'पडद्याकडे सरकवा'),
  reset: pair('Reset experiment', 'मूळ स्थितीत आणा'),
  help: pair('Explore with guidance', 'मार्गदर्शनासह प्रयोग करा'),
  title: pair('Light Laboratory', 'प्रकाश प्रयोगशाळा'),
  model: pair('Illustrative model with one point of light. Real shadows may look different.',
    'हे एका बिंदूपासून येणाऱ्या प्रकाशाचे साधे चित्र आहे. प्रत्यक्ष सावल्या वेगळ्या दिसू शकतात.'),
  intro: pair('Move an opaque object between a fixed light and a screen.',
    'स्थिर प्रकाशस्रोत आणि पडदा यांच्या मधील अपारदर्शक वस्तू हलवा.'),
  goal: pair('Your goal is to compare shadow sizes. Start, move one step at a time and watch the screen.',
    'सावल्यांच्या आकारांची तुलना करूया. प्रयोग सुरू करा. वस्तू एका वेळी एक स्थान सरकवा आणि पडद्याकडे पाहा.'),
  diagram: pair('Light on the left, object in the middle, screen on the right. Two rays pass through the object’s edges to the ends of the striped shadow.',
    'डावीकडे प्रकाशस्रोत, मध्ये वस्तू आणि उजवीकडे पडदा आहे. वस्तूच्या कडांना लागून जाणारे दोन किरण पट्टे असलेल्या सावलीची टोके दाखवतात.'),
});

export const guidance = Object.freeze({
  question: pair('What changes in the shadow when you move the object?', 'वस्तू हलवल्यावर सावलीत काय बदल होतो?'),
  guide: pair('Try one step toward the light. If you are already there, move toward the screen first.',
    'वस्तू एक स्थान प्रकाशाकडे सरकवा. ती अगदी जवळ असेल तर आधी पडद्याकडे सरकवा.'),
  example: pair('Compare the shadow at positions 2 and 5. Use the stripes to find its ends.',
    'दुसऱ्या आणि पाचव्या स्थानांवरील सावल्या पाहा. पट्ट्यांच्या मदतीने सावलीची टोके शोधा.'),
  another: pair('Imagine your hand between a torch and a wall. Picture the shadow as you move your hand.',
    'विजेरी आणि भिंत यांच्यामध्ये तुमचा हात आहे अशी कल्पना करा. हात हलवताना सावली कशी दिसेल?'),
  reflect: pair('What did you notice when the object was closer to the light?',
    'वस्तू प्रकाशस्रोताच्या जवळ असताना तुम्हाला काय जाणवले?'),
});

export const marathiShell = Object.freeze({
  labels: Object.freeze({ enter: 'सुरू करा', pause: 'थांबा', resume: 'पुढे सुरू ठेवा',
    complete: 'प्रयोग पूर्ण करा', exit: 'बाहेर पडा', content: 'प्रकाशाचा प्रयोग', guidance: 'मार्गदर्शन' }),
  statusText: Object.freeze({ unavailable: 'प्रयोग उपलब्ध नाही.', ready: 'प्रयोगासाठी तयार.', loading: 'तयारी सुरू आहे.',
    active: 'प्रयोग सुरू आहे.', paused: 'प्रयोग थांबवला आहे.', completing: 'प्रयोग पूर्ण होत आहे.',
    completed: 'तुम्ही हा प्रयोग पूर्ण केला.', disposed: 'प्रयोग बंद केला आहे.' }),
});

export function observation(position: number, lang: Language) {
  const ratio = Number((projection(position).shadowHeight / bench.objectHeight).toFixed(2));
  return lang === 'mr'
    ? `स्थान ${position} / ${bench.last}. पडद्यावरील सावलीची उंची वस्तूच्या उंचीच्या सुमारे ${ratio} पट आहे.`
    : `Position ${position} of ${bench.last}. The shadow on the screen is about ${ratio} times as tall as the object.`;
}
