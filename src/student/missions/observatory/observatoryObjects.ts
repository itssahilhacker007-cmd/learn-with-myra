export const pair = (en: string, mr: string) => Object.freeze({ en, mr });
export type Language = keyof ReturnType<typeof pair>;
type Text = ReturnType<typeof pair>;

function target<Id extends string>(id: Id, name: Text, appearance: Text, explanation: Text) {
  return Object.freeze({ id, name, appearance, explanation });
}

export const targets = Object.freeze([
  target('star', pair('Star', 'तारा'),
    pair('A tiny point on the left. Stars can seem to twinkle as their light passes through Earth’s changing atmosphere.',
      'डावीकडे छोटा ठिपका. ताऱ्यांचा प्रकाश पृथ्वीच्या बदलत्या वातावरणातून जाताना तारे लुकलुकताना दिसू शकतात.'),
    pair('Stars make their own light. The Sun is the nearest star to Earth. Other stars look tiny because they are very far away.',
      'तारे स्वतःचा प्रकाश निर्माण करतात. सूर्य हा पृथ्वीच्या सर्वात जवळचा तारा आहे. इतर तारे खूप दूर असल्यामुळे लहान दिसतात.')),
  target('moon', pair('Moon', 'चंद्र'),
    pair('A bright crescent high on the right. The part we see lit up changes as the Moon travels around Earth.',
      'वर उजवीकडे चंद्रकोर. चंद्र पृथ्वीभोवती फिरताना आपल्याला दिसणारा उजळ भाग बदलतो.'),
    pair('The Moon is Earth’s natural satellite. We see it because sunlight reflects off its surface and reaches our eyes.',
      'चंद्र हा पृथ्वीचा नैसर्गिक उपग्रह आहे. सूर्याचा प्रकाश चंद्राच्या पृष्ठभागावरून परावर्तित होऊन आपल्या डोळ्यांपर्यंत पोहोचतो. त्यामुळे चंद्र दिसतो.')),
  target('venus', pair('Venus', 'शुक्र'),
    pair('A bright point low on the right. Depending on its position, Venus can appear after sunset or before sunrise.',
      'खाली उजवीकडे तेजस्वी ठिपका. शुक्राच्या स्थानानुसार तो सूर्यास्तानंतर किंवा सूर्योदयापूर्वी दिसू शकतो.'),
    pair('Venus is a planet that travels around the Sun. It looks bright because it reflects sunlight.',
      'शुक्र हा सूर्याभोवती फिरणारा ग्रह आहे. तो सूर्यप्रकाश परावर्तित करतो म्हणून तेजस्वी दिसतो.')),
  target('dipper', pair('Big Dipper · Saptarshi', 'सप्तर्षी · बिग डिपर'),
    pair('Look near the middle for a bowl of four stars and a handle of three. The guide lines help us see the shape. They do not physically join the stars.',
      'मध्यभागी चार ताऱ्यांचे भांडे आणि तीन ताऱ्यांची दांडी पाहा. आकार ओळखण्यासाठी रेषा काढल्या आहेत. त्या प्रत्यक्षात ताऱ्यांना जोडत नाहीत.'),
    pair('The Big Dipper, also known as Saptarshi, is a pattern of seven prominent stars in the larger Ursa Major constellation. Stars that look close together may be far apart in space.',
      'सप्तर्षी म्हणजे बिग डिपर. हा अर्सा मेजर या मोठ्या तारकासमूहातील सात ठळक ताऱ्यांचा आकार आहे. जवळ दिसणारे तारे अंतराळात खूप दूर असू शकतात.')),
  target('meteor', pair('Meteor', 'उल्का'),
    pair('The streak at the upper left pictures a brief flash. It does not stay in one spot.',
      'वर डावीकडची रेघ क्षणभर चमकणारा प्रकाश दाखवते. ती एका जागी कायम राहत नाही.'),
    pair('A meteor is a brief streak of light. Material from space enters Earth’s atmosphere and makes the surrounding gas and the material glow. No star is falling.',
      'उल्का म्हणजे क्षणभर दिसणारी प्रकाशरेषा. अंतराळातील पदार्थ पृथ्वीच्या वातावरणात शिरतो तेव्हा तो पदार्थ आणि भोवतालचा वायू चमकतात. तारा पडत नाही.')),
]);

export type TargetId = typeof targets[number]['id'];
export const findTarget = (id: unknown) => targets.find(item => item.id === id);

// Schematic SVG units, origin at upper left. Follow the handle into the
// upper-left corner of the bowl, then close the bowl at that same star.
const point = (x: number, y: number) => Object.freeze({ x, y });
export const pattern = Object.freeze([
  point(201, 103), point(251, 88), point(298, 102), point(342, 132),
  point(449, 112), point(429, 181), point(359, 190),
]);
const edge = (from: number, to: number) => Object.freeze([from, to] as const);
export const connections = Object.freeze([
  edge(0,1), edge(1,2), edge(2,3), edge(3,4), edge(4,5), edge(5,6), edge(6,3),
]);
