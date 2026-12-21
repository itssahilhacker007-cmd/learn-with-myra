import { satelliteGeometry } from './satelliteGeometry';

const pair = (en: string, mr: string) => Object.freeze({ en, mr });
export type Language = keyof ReturnType<typeof pair>;
export const prompts = Object.freeze(['question', 'guide', 'example', 'another', 'reflect'] as const);
export type Prompt = typeof prompts[number];

export const applications = Object.freeze(['communication', 'weather', 'navigation'] as const);
export type Application = typeof applications[number];

export const labels = Object.freeze({
  title: pair('Satellite Station', 'उपग्रह केंद्र'),
  intro: pair('Welcome to the station! The Moon is Earth’s natural satellite. An artificial satellite is an object people make and place in orbit around Earth or another body in space.',
    'केंद्रात स्वागत आहे! चंद्र हा पृथ्वीचा नैसर्गिक उपग्रह आहे. माणसांनी बनवून पृथ्वीभोवती किंवा दुसऱ्या खगोलीय वस्तूभोवती कक्षेत सोडलेली वस्तू म्हणजे कृत्रिम उपग्रह.'),
  gravity: pair('A satellite moves forward while Earth’s gravity pulls it inward. Together these motions curve its path around Earth.',
    'उपग्रह पुढे सरकतो आणि पृथ्वीचे गुरुत्वाकर्षण त्याला आतल्या दिशेने ओढते. त्यामुळे त्याचा मार्ग वळतो आणि तो पृथ्वीभोवती फिरतो.'),
  goal: pair('Use Next or Previous to find where the station has a clear straight path to the satellite.',
    'पुढचे किंवा मागचे स्थान निवडा. केंद्रापासून उपग्रहापर्यंतचा सरळ मार्ग कुठे मोकळा आहे ते पाहा.'),
  model: pair('This simple diagram is not to scale. It does not show exact orbit times, radio coverage or live satellite operations.',
    'हे सोपे चित्र प्रमाणात नाही. यात कक्षेतील अचूक वेळा, रेडिओ संदेश पोहोचण्याचे क्षेत्र किंवा उपग्रहाचे थेट कामकाज दाखवलेले नाही.'),
  orbit: pair('Earth and its orbiting satellite', 'पृथ्वी आणि तिच्याभोवती फिरणारा उपग्रह'),
  earth: pair('Earth', 'पृथ्वी'),
  station: pair('Ground station', 'भूकेंद्र'),
  satellite: pair('Satellite', 'उपग्रह'),
  path: pair('Direct signal path', 'संदेशाचा सरळ मार्ग'),
  map: pair('The receiving station is on the right edge of Earth. The satellite with solar panels moves counterclockwise.',
    'संदेश घेणारे केंद्र पृथ्वीच्या उजव्या कडेवर आहे. सौर पटलांचा उपग्रह घड्याळाच्या काट्यांच्या उलट दिशेने फिरतो.'),
  clear: pair('Clear path', 'मोकळा मार्ग'),
  blocked: pair('Earth in the way', 'मध्ये पृथ्वी'),
  visible: pair('The straight line from the ground station to the satellite is clear in this model.',
    'या चित्रात भूकेंद्रापासून उपग्रहापर्यंतचा सरळ मार्ग मोकळा आहे.'),
  obstructed: pair('Earth blocks the direct path between the ground station and the satellite. A cross marks the obstruction.',
    'भूकेंद्र आणि उपग्रह यांच्या सरळ मार्गात पृथ्वीचा अडथळा येतो. फुली हा अडथळा दाखवते.'),
  limit: pair('We are checking just one path. Even a clear path cannot promise reception. Other satellites may still carry messages when this path is blocked.',
    'आपण एकच मार्ग पाहत आहोत. मार्ग मोकळा असला तरी संदेश मिळेलच असे नाही. हा मार्ग अडला तरी इतर उपग्रह संदेश पोहोचवू शकतात.'),
  cycle: pair('Explore the orbit · After 8 comes 1', 'कक्षा पाहा · ८ नंतर पुन्हा १'),
  previous: pair('Previous position', 'मागचे स्थान'),
  next: pair('Next position', 'पुढचे स्थान'),
  reset: pair('Reset experiment', 'प्रयोग पुन्हा सुरू करा'),
  jobs: pair('How satellites help us', 'उपग्रह आपल्याला कशी मदत करतात?'),
  separate: pair('Different satellites have different jobs. Choose an example to read about it. The orbit above stays the same.',
    'वेगवेगळ्या उपग्रहांची कामे वेगवेगळी असतात. उदाहरण निवडून वाचा. वरची कक्षा बदलणार नाही.'),
  communication: pair('Communication', 'संदेशवहन'),
  weather: pair('Weather observation', 'हवामान निरीक्षण'),
  navigation: pair('Navigation', 'मार्गदर्शन व स्थान शोधणे'),
  exampleLabel: pair('Everyday example', 'रोजचे उदाहरण'),
  help: pair('Curious? Choose a prompt', 'आणखी जाणून घ्यायचे आहे? एक पर्याय निवडा'),
  question: pair('Wonder', 'विचार करा'),
  guide: pair('Guide me', 'मार्गदर्शन'),
  example: pair('Example', 'उदाहरण'),
  another: pair('Another way', 'दुसरी कल्पना'),
  reflect: pair('Reflect', 'मागे वळून पाहा'),
  close: pair('Close prompt', 'सूचना बंद करा'),
});

export const explanations = Object.freeze({
  communication: pair('Communication satellites receive signals from one place and relay them to another.',
    'संदेशवहन उपग्रह एका ठिकाणाहून संकेत घेतात आणि दुसऱ्या ठिकाणी पाठवतात.'),
  weather: pair('Weather satellites observe clouds and other conditions in the atmosphere.',
    'हवामान उपग्रह ढग आणि वातावरणातील इतर परिस्थितीचे निरीक्षण करतात.'),
  navigation: pair('Navigation satellites send signals. A receiver that can read signals from several satellites uses them together to find its location.',
    'दिशादर्शक उपग्रह संकेत पाठवतात. हे संकेत वाचू शकणारे यंत्र अनेक उपग्रहांचे संकेत एकत्र वापरून स्वतःचे स्थान शोधते.'),
});

export const examples = Object.freeze({
  communication: pair('A television programme can travel from a studio to a distant village.',
    'दूरचित्रवाणीचा कार्यक्रम स्टुडिओतून दूरच्या गावात पोहोचू शकतो.'),
  weather: pair('Cloud pictures help forecasters predict rain.', 'ढगांच्या चित्रांमुळे पावसाचा अंदाज लावण्यास मदत होते.'),
  navigation: pair('A map on a phone can show where you are on a trip.', 'प्रवासात फोनवरील नकाशा तुमचे स्थान दाखवू शकतो.'),
});

export const guidance = Object.freeze({
  question: pair('Can the station see the satellite at every position?', 'प्रत्येक स्थानावरून केंद्राला उपग्रह दिसू शकतो का?'),
  guide: pair('Move one step. Look for a line or a cross by the station.', 'एक पाऊल पुढे जा. केंद्राजवळ रेषा किंवा फुली शोधा.'),
  example: pair('Compare the paths at positions 1 and 5.', 'स्थान १ आणि ५ येथील मार्गांची तुलना करा.'),
  another: pair('Imagine a toy behind a big ball. Can the ball block your view?', 'मोठ्या चेंडूमागे खेळणे आहे असे समजा. चेंडूमुळे खेळणे दिसेनासे होईल का?'),
  reflect: pair('What changed as the satellite moved to the far side of Earth?', 'उपग्रह पृथ्वीच्या पलीकडे गेल्यावर काय बदलले?'),
});

const directions = [
  pair('right', 'उजवीकडे'), pair('upper right', 'वर उजवीकडे'), pair('above', 'वर'), pair('upper left', 'वर डावीकडे'),
  pair('left', 'डावीकडे'), pair('lower left', 'खाली डावीकडे'), pair('below', 'खाली'), pair('lower right', 'खाली उजवीकडे'),
];

export function location(position: number, lang: Language) {
  satelliteGeometry(position);
  return (lang === 'en' ? 'Position ' + position + ' of 8 · ' : 'स्थान ' + position + ' / 8 · ') + directions[position - 1][lang];
}

export const marathiShell = {
  labels: { enter: 'सुरू करा', pause: 'थांबा', resume: 'पुढे सुरू ठेवा', complete: 'मोहीम पूर्ण करा',
    exit: 'बाहेर पडा', content: 'उपग्रहाचे निरीक्षण', guidance: 'मार्गदर्शन' },
  statusText: { unavailable: 'मोहीम उपलब्ध नाही.', ready: 'मोहिमेसाठी तयार.', loading: 'तयारी सुरू आहे.',
    active: 'मोहीम सुरू आहे.', paused: 'मोहीम थांबवली आहे.', completing: 'मोहीम पूर्ण होत आहे.',
    completed: 'तुम्ही ही मोहीम पूर्ण केली.', disposed: 'मोहीम बंद केली आहे.' },
};
