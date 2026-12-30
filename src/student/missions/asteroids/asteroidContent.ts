import { pair } from './asteroidInventory';

export const prompts = Object.freeze(['question', 'guide', 'example', 'another', 'reflect'] as const);
export type Prompt = typeof prompts[number];
export const guidance = Object.freeze({
  question: pair('What do you notice about the gaps between asteroids?', 'लघुग्रहांमधील मोकळ्या जागेबद्दल काय जाणवते?'),
  guide: pair('Choose an asteroid. Go one step forward and watch its marker.', 'लघुग्रह निवडा. एक टप्पा पुढे जा आणि त्याची खूण पाहा.'),
  example: pair('Compare two paths. Which is closer to the Sun?', 'दोन कक्षा पाहा. कोणती सूर्याच्या अधिक जवळ आहे?'),
  another: pair('Imagine runners on different tracks around the same centre.', 'एकाच केंद्राभोवती वेगवेगळ्या मार्गांवर धावणाऱ्या मुलांची कल्पना करा.'),
  reflect: pair('When you moved one asteroid, what changed? What stayed the same?', 'एक लघुग्रह हलवल्यावर काय बदलले? काय तसेच राहिले?'),
});

export const labels = Object.freeze({
  title: pair('Asteroid Explorer', 'लघुग्रहांचा शोध'),
  intro: pair('Welcome, explorer! Visit the space between Mars and Jupiter.', 'चला, मंगळ आणि गुरू यांच्यामधील अवकाश पाहूया!'),
  goal: pair('Find the main asteroid belt and compare four fictional asteroid shapes.', 'मुख्य लघुग्रह पट्टा शोधा आणि चार काल्पनिक लघुग्रहांच्या आकारांची तुलना करा.'),
  instructions: pair('Choose an example, then use Next or Previous to explore its path.', 'एक उदाहरण निवडा. त्याची कक्षा पाहण्यासाठी पुढचा किंवा मागचा टप्पा निवडा.'),
  model: pair('This is an illustration, not a live tracking map. Objects are enlarged. Distances and counts are examples. Real asteroids are much farther apart. Steps do not measure elapsed time.',
    'हे चित्र आहे. यात थेट मागोवा घेतलेला नाही. वस्तू मोठ्या करून दाखवल्या आहेत. अंतरे आणि संख्या फक्त उदाहरणे आहेत. प्रत्यक्षात लघुग्रह खूप दूरदूर असतात. टप्पे म्हणजे प्रत्यक्ष गेलेला वेळ नाही.'),
  belt: pair('The main asteroid belt', 'मुख्य लघुग्रह पट्टा'),
  location: pair('Many asteroids orbit in the main belt between the orbits of Mars and Jupiter. There is lots of empty space in the belt. Some asteroids travel outside it.',
    'अनेक लघुग्रह मंगळ आणि गुरू यांच्या कक्षांमधील मुख्य पट्ट्यात फिरतात. पट्ट्यात खूप मोकळी जागा असते. काही लघुग्रह पट्ट्याबाहेरही फिरतात.'),
  reference: pair('The Sun is at the centre. Mars and Jupiter are held still here for comparison. Both really travel around the Sun.',
    'सूर्य मध्यभागी आहे. तुलनेसाठी मंगळ आणि गुरू स्थिर दाखवले आहेत. प्रत्यक्षात दोन्ही ग्रह सूर्याभोवती फिरतात.'),
  sun: pair('Sun', 'सूर्य'), mars: pair('Mars', 'मंगळ'), jupiter: pair('Jupiter', 'गुरू'),
  inspect: pair('Inspect a fictional asteroid', 'काल्पनिक लघुग्रह पाहा'),
  select: pair('Choose a marker by name. Its orbit will appear as a dashed circle.', 'खुणेचे नाव निवडा. त्या लघुग्रहाची कक्षा तुटक वर्तुळाने दिसेल.'),
  material: pair('Material in this example', 'या उदाहरणातील पदार्थ'),
  appearance: pair('Asteroids can have uneven surfaces, hollows or impact craters. Colours and enlarged details are illustrative. Looks alone cannot tell us what an asteroid is made of.',
    'लघुग्रहांवर उंचवटे, खड्डे किंवा आघाताने बनलेली विवरे असू शकतात. रंग आणि मोठे करून दाखवलेले तपशील काल्पनिक आहेत. फक्त दिसण्यावरून लघुग्रह कशाचा बनला आहे हे ठरवता येत नाही.'),
  step: pair('Step', 'टप्पा'), lane: pair('Path in the main belt, counting out from the Sun', 'सूर्याकडून मोजताना मुख्य पट्ट्यातील कक्षा'),
  previous: pair('Previous position', 'मागचा टप्पा'), next: pair('Next position', 'पुढचा टप्पा'),
  back: pair('Previous revisits a picture. It does not reverse a real asteroid’s motion.', 'मागचा टप्पा आधीचे चित्र दाखवतो. प्रत्यक्ष लघुग्रहाची गती उलट होत नाही.'),
  clear: pair('Clear selection', 'निवड रद्द करा'), reset: pair('Reset exploration', 'पुन्हा सुरुवात करा'),
  about: pair('What are asteroids?', 'लघुग्रह म्हणजे काय?'),
  facts: pair('Asteroids are small bodies that orbit the Sun. Many contain rock, metal or a mix. Many smaller ones have irregular shapes. We usually see asteroids because they reflect sunlight.',
    'लघुग्रह हे सूर्याभोवती फिरणारे छोटे पिंड आहेत. अनेक लघुग्रहांत खडक, धातू किंवा त्यांचे मिश्रण असते. अनेक छोट्या लघुग्रहांचे आकार अनियमित असतात. ते सूर्यप्रकाश परावर्तित करतात म्हणून आपल्याला सहसा दिसतात.'),
  motion: pair('An asteroid moves forward as the Sun’s gravity pulls it inward, curving its path. Our circles simplify real orbits. Paths can be oval and tilted. Different asteroids can take different times to go around the Sun.',
    'लघुग्रह पुढे सरकतो आणि सूर्याचे गुरुत्वाकर्षण त्याला आत ओढते. त्यामुळे त्याचा मार्ग वळतो. येथे सोपी वर्तुळे दाखवली आहेत. खऱ्या कक्षा लंबवर्तुळाकार आणि कललेल्या असू शकतात. सूर्याभोवती फिरायला वेगवेगळ्या लघुग्रहांना वेगवेगळा वेळ लागू शकतो.'),
  meteor: pair('A meteor is a brief streak of light when material enters Earth’s atmosphere. No star is falling. The rocks in this belt are not meteor streaks.',
    'पृथ्वीच्या वातावरणात पदार्थ शिरताना क्षणभर दिसणारी प्रकाशरेषा म्हणजे उल्का. तारा पडत नाही. पट्ट्यातील लघुग्रह म्हणजे उल्का नाहीत.'),
  compare: pair('Compare an asteroid and a comet', 'लघुग्रह आणि धूमकेतू यांची तुलना करा'),
  both: pair('Both orbit the Sun. Asteroids often contain rock or metal. Comets contain lots of ice, dust and rock. Their materials can overlap.',
    'दोन्ही सूर्याभोवती फिरतात. लघुग्रहांत बहुधा खडक किंवा धातू असतात. धूमकेतूंमध्ये भरपूर बर्फ, धूळ आणि खडक असतात. काही पदार्थ दोन्हींमध्ये असू शकतात.'),
  activity: pair('Near the Sun, some comet ice can turn into gas and release dust. Gas and dust can form a cloud around the comet and sometimes tails. Tails generally point away from the Sun. They are not always visible.',
    'सूर्याजवळ धूमकेतूतील काही बर्फाचे वायूत रूपांतर होऊ शकते आणि धूळ बाहेर पडते. वायू आणि धूळ यांचा ढग धूमकेतूभोवती तयार होऊ शकतो. कधी शेपट्याही तयार होतात. त्या सहसा सूर्याच्या विरुद्ध दिशेला पसरतात. त्या नेहमी दिसत नाहीत.'),
  help: pair('Choose a thought starter', 'विचार करण्यासाठी पर्याय निवडा'),
  question: pair('Wonder', 'विचार करा'), guide: pair('Guide me', 'मार्गदर्शन'),
  example: pair('Example', 'उदाहरण'), another: pair('Another way', 'दुसरी कल्पना'),
  reflect: pair('Reflect', 'मागे वळून पाहा'), close: pair('Close prompt', 'सूचना बंद करा'),
});

export const marathiShell = {
  labels: { enter: 'सुरू करा', pause: 'थांबा', resume: 'पुढे सुरू ठेवा', complete: 'मोहीम पूर्ण करा',
    exit: 'बाहेर पडा', content: 'लघुग्रहांचे निरीक्षण', guidance: 'मार्गदर्शन' },
  statusText: { unavailable: 'मोहीम उपलब्ध नाही.', ready: 'मोहिमेसाठी तयार.', loading: 'तयारी सुरू आहे.',
    active: 'मोहीम सुरू आहे.', paused: 'मोहीम थांबवली आहे.', completing: 'मोहीम पूर्ण होत आहे.',
    completed: 'तुम्ही ही मोहीम पूर्ण केली.', disposed: 'मोहीम बंद केली आहे.' },
};
