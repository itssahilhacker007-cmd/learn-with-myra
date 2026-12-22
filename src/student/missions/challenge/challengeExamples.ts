export const pair = (en: string, mr: string) => Object.freeze({ en, mr });
export type Language = keyof ReturnType<typeof pair>;
type Text = ReturnType<typeof pair>;

function example<K extends string>(key: K, title: Text, prompt: Text, options: [Text, Text, Text]) {
  const id = `preview-${key}` as const;
  return Object.freeze({
    id, title, prompt,
    options: Object.freeze(options.map((label, i) => Object.freeze({ id: `${id}-${i}`, label }))),
  });
}

export const cards = Object.freeze([
  example('sky', pair('Night Sky Observatory','रात्रीच्या आकाशाची वेधशाळा'),
    pair('What would you like to watch in the night sky?', 'रात्रीच्या आकाशात तुम्हाला काय पाहायला आवडेल?'),
    [pair('The Moon','चंद्र'),pair('A group of stars','ताऱ्यांचा समूह'),pair('A bright planet','तेजस्वी ग्रह')]),
  example('light', pair('Light Laboratory','प्रकाश प्रयोगशाळा'),
    pair('Which light experiment would you like to try?', 'प्रकाशाचा कोणता प्रयोग करून पाहायला आवडेल?'),
    [pair('Making shadows','सावल्या तयार करणे'),pair('Using a mirror','आरसा वापरणे'),pair('Splitting light into colours','प्रकाशाचे रंग वेगळे करणे')]),
  example('solar', pair('Solar System Builder','सूर्यमाला तयार करा'),
    pair('What would you like to add to a Solar System model?', 'सूर्यमालेच्या प्रतिकृतीत काय जोडायला आवडेल?'),
    [pair('The Sun','सूर्य'),pair('A planet','ग्रह'),pair('A comet','धूमकेतू')]),
  example('planet', pair('Planet Exploration','ग्रहांचा शोध'),
    pair('Which planet would you like to inspect?', 'कोणता ग्रह जवळून पाहायला आवडेल?'),
    [pair('Mars','मंगळ'),pair('Jupiter','गुरू'),pair('Saturn','शनी')]),
  example('moon', pair('Moon Mission','चंद्र मोहीम'),
    pair('Which view of the Moon interests you?', 'चंद्राचे कोणते रूप तुम्हाला आवडते?'),
    [pair('A thin crescent','कोर'),pair('A half moon','अर्धचंद्र'),pair('A full moon','पूर्ण चंद्र')]),
  example('rock', pair('Asteroid Explorer','लघुग्रहांचा शोध'),
    pair('What would you like to notice about an asteroid?', 'लघुग्रहाचे कोणते वैशिष्ट्य पाहायला आवडेल?'),
    [pair('Its shape','त्याचा आकार'),pair('Its surface','त्याचा पृष्ठभाग'),pair('Its orbit','त्याची कक्षा')]),
  example('satellite', pair('Satellite Station','उपग्रह केंद्र'),
    pair('Which use of satellites interests you?', 'उपग्रहांचा कोणता उपयोग तुम्हाला जाणून घ्यायला आवडेल?'),
    [pair('Watching weather','हवामानाचे निरीक्षण'),pair('Finding directions','दिशा शोधणे'),pair('Sending messages','संदेश पाठवणे')]),
  example('compare', pair('Cosmic Classification','अंतराळातील वस्तूंचे वर्गीकरण'),
    pair('Which objects would you like to compare?', 'कोणत्या वस्तूंची तुलना करायला आवडेल?'),
    [pair('Stars and planets','तारे आणि ग्रह'),pair('Planets and moons','ग्रह आणि चंद्र'),pair('Comets and asteroids','धूमकेतू आणि लघुग्रह')]),
]);
export type CardId = typeof cards[number]['id'];
