import { pair } from './observatoryObjects';

export const prompts = Object.freeze(['question', 'guide', 'example', 'another', 'reflect'] as const);
export type Prompt = typeof prompts[number];
export const guidance = Object.freeze({
  question: pair('Does everything bright in the sky make its own light?', 'आकाशात चमकणारी प्रत्येक वस्तू स्वतःचा प्रकाश तयार करते का?'),
  guide: pair('Choose Star and then Venus. What makes each one shine?', 'आधी तारा आणि मग शुक्र निवडा. ते कशामुळे चमकतात?'),
  example: pair('Compare the Moon and a star. Look at their shapes.', 'चंद्र आणि तारा यांची तुलना करा. त्यांचे आकार पाहा.'),
  another: pair('Imagine a lamp and a ball beside it. Which makes light? Which reflects it?', 'दिवा आणि त्याजवळचा चेंडू डोळ्यांसमोर आणा. कोण प्रकाश निर्माण करतो? कोण तो परावर्तित करतो?'),
  reflect: pair('What looked alike? What differences did you notice?', 'काय सारखे दिसले? कोणते फरक जाणवले?'),
});

export const labels = Object.freeze({
  title: pair('Night Sky Observatory', 'रात्रीच्या आकाशाची वेधशाळा'),
  intro: pair('Welcome, sky explorer! Discover sights we sometimes see at night.', 'चला, रात्री आकाशात कधी कधी दिसणाऱ्या गोष्टी शोधूया!'),
  goal: pair('Observe and compare points of light, shapes and patterns.', 'प्रकाशाचे ठिपके, आकार आणि रचना पाहा व त्यांची तुलना करा.'),
  instructions: pair('Choose a name to find it in the picture. Add two different sights to compare them.', 'चित्रात शोधण्यासाठी नाव निवडा. तुलना करण्यासाठी दोन वेगवेगळ्या गोष्टी निवडा आणि जोडा.'),
  model: pair('This illustration is not a live sky map. Positions, brightness and relative sizes are only examples. You may not see all five together at your time and place.',
    'हे काल्पनिक चित्र आहे. यात आकाशाचे थेट दृश्य नाही. स्थाने, तेज आणि आकारांचे प्रमाण अचूक नाही. तुमच्या ठिकाणी एकाच वेळी या पाचही गोष्टी दिसतीलच असे नाही.'),
  sky: pair('Above the hills', 'डोंगरांवरील आकाश'),
  scene: pair('A brief meteor streak and a star on the left, seven stars in the middle, a crescent Moon and bright Venus on the right.',
    'डावीकडे क्षणिक उल्कारेषा आणि तारा, मध्यभागी सात तारे, उजवीकडे चंद्रकोर आणि तेजस्वी शुक्र.'),
  choose: pair('What catches your eye?', 'तुमचे लक्ष कशाकडे गेले?'),
  overlay: pair('Show star pattern', 'ताऱ्यांचा आकार दाखवा'),
  clear: pair('Clear selection', 'निवड रद्द करा'),
  reset: pair('Reset exploration', 'पुन्हा सुरुवात करा'),
  compare: pair('Compare two observations', 'दोन निरीक्षणांची तुलना करा'),
  add: pair('Add to comparison', 'तुलनेसाठी जोडा'),
  full: pair('Both spaces are full. Remove one before adding another.', 'दोन्ही जागा भरल्या आहेत. दुसरी गोष्ट जोडण्यापूर्वी एक काढा.'),
  included: pair('Already in comparison', 'तुलनेसाठी आधीच जोडले आहे'),
  remove: pair('Remove', 'काढा'),
  clearPair: pair('Clear comparison', 'तुलना रिकामी करा'),
  empty: pair('Open space', 'रिकामी जागा'),
  count: pair('In comparison', 'तुलनेसाठी निवडलेले'),
  none: pair('Choose an observation above.', 'वरील निरीक्षण निवडा.'),
  help: pair('Choose a thought starter', 'विचार करण्यासाठी पर्याय निवडा'),
  question: pair('Wonder', 'विचार करा'), guide: pair('Guide me', 'मार्गदर्शन'),
  example: pair('Example', 'उदाहरण'), another: pair('Another way', 'दुसरी कल्पना'),
  reflect: pair('Reflect', 'मागे वळून पाहा'), close: pair('Close prompt', 'सूचना बंद करा'),
});

export const marathiShell = {
  labels: { enter: 'सुरू करा', pause: 'थांबा', resume: 'पुढे सुरू ठेवा', complete: 'मोहीम पूर्ण करा',
    exit: 'बाहेर पडा', content: 'आकाशाचे निरीक्षण', guidance: 'मार्गदर्शन' },
  statusText: { unavailable: 'मोहीम उपलब्ध नाही.', ready: 'मोहिमेसाठी तयार.', loading: 'तयारी सुरू आहे.',
    active: 'मोहीम सुरू आहे.', paused: 'मोहीम थांबवली आहे.', completing: 'मोहीम पूर्ण होत आहे.',
    completed: 'तुम्ही ही मोहीम पूर्ण केली.', disposed: 'मोहीम बंद केली आहे.' },
};
