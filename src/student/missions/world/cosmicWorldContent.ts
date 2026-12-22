export type Language = 'en' | 'mr';
const pair = (en: string, mr: string) => Object.freeze({ en, mr });
function topic<K extends string>(id: K, title: ReturnType<typeof pair>, description: ReturnType<typeof pair>) {
  return Object.freeze({ id, title, description });
}

export const destinations = Object.freeze([
  topic('sky', pair('Night Sky Observatory','रात्रीच्या आकाशाची वेधशाळा'),
    pair('Look for patterns in the stars.', 'ताऱ्यांमधील आकृत्या शोधा.')),
  topic('light', pair('Light Laboratory','प्रकाश प्रयोगशाळा'),
    pair('Experiment with light and shadows.', 'प्रकाश आणि सावल्यांचे प्रयोग करा.')),
  topic('solar', pair('Solar System Builder','सूर्यमाला तयार करा'),
    pair('Arrange eight planets with a little guidance.', 'मार्गदर्शन घेऊन आठ ग्रहांची मांडणी करा.')),
  topic('planets', pair('Planet Exploration','ग्रहांचा शोध'),
    pair('Compare worlds around our Sun.', 'सूर्याभोवती फिरणाऱ्या ग्रहांची तुलना करा.')),
  topic('moon', pair('Moon Mission','चंद्र मोहीम'),
    pair('Explore the Moon’s changing appearance.', 'चंद्राची बदलती रूपे पाहा.')),
  topic('asteroids', pair('Asteroid Explorer','लघुग्रहांचा शोध'),
    pair('Follow an asteroid around the Sun.', 'सूर्याभोवती लघुग्रहाचा प्रवास पाहा.')),
  topic('satellite', pair('Satellite Station','उपग्रह केंद्र'),
    pair('Discover how satellites help us.', 'उपग्रह आपल्याला कशी मदत करतात ते पाहा.')),
  topic('classification', pair('Cosmic Classification','अंतराळातील वस्तूंचे वर्गीकरण'),
    pair('Group objects by what you notice.', 'निरीक्षण करून वस्तूंचे गट करा.')),
  topic('preview', pair('Final Challenge','अंतिम आव्हान'),
    pair('Ungraded preview. Choices are temporary.', 'गुण न देणारे प्रात्यक्षिक. निवडी तात्पुरत्या आहेत.')),
]);

export type Destination = typeof destinations[number]['id'];
if (destinations.length !== 9 || new Set(destinations.map(d => d.id)).size !== 9) {
  throw Error('Invalid demonstration catalogue');
}
export const destination = (id: unknown) => destinations.find(item => item.id === id);

export const copy = Object.freeze({
  title: pair('Cosmic Adventure','अंतराळातील सफर'),
  guide: pair('Where shall we go? Choose any stop on the star map.', 'कुठे जाऊया? ताऱ्यांच्या नकाशावर कोणतेही ठिकाण निवडा.'),
  notice: pair('Practice demo only. No grades or progress are saved.', 'फक्त सरावाचे प्रात्यक्षिक. गुण किंवा प्रगती जतन केली जात नाही.'),
  language: pair('Language','भाषा'),
  open: pair('Explore','पाहा'),
  back: pair('Choose Exit to return to the star map.', 'ताऱ्यांच्या नकाशावर परतण्यासाठी बाहेर पडा हे बटण निवडा.'),
  unavailable: pair('This demo is unavailable.', 'हे प्रात्यक्षिक उपलब्ध नाही.'),
  closed: pair('This demo has closed.', 'हे प्रात्यक्षिक बंद झाले आहे.'),
});
