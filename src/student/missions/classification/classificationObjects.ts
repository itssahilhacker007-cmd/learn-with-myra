export const pair = (en: string, mr: string) => Object.freeze({ en, mr });
export type Language = keyof ReturnType<typeof pair>;

function object<Id extends string>(id: Id, name: ReturnType<typeof pair>, description: ReturnType<typeof pair>) {
  return Object.freeze({ id, name, description });
}

export const objects = Object.freeze([
  object('sun', pair('Sun', 'सूर्य'), pair(
    'The Sun is a star. It makes its own light and releases energy.',
    'सूर्य हा तारा आहे. तो स्वतःचा प्रकाश निर्माण करतो आणि ऊर्जा बाहेर सोडतो.')),
  object('earth', pair('Earth', 'पृथ्वी'), pair(
    'Earth is a planet that travels around the Sun. Look for land and oceans.',
    'पृथ्वी हा सूर्याभोवती फिरणारा ग्रह आहे. चित्रात जमीन आणि महासागर शोधा.')),
  object('saturn', pair('Saturn', 'शनी'), pair(
    'Saturn is a planet that travels around the Sun. Its rings stand out. Other planets have rings too.',
    'शनी हा सूर्याभोवती फिरणारा ग्रह आहे. त्याची कडी ठळक दिसतात. इतर काही ग्रहांनाही कडी आहेत.')),
  object('moon', pair('Moon', 'चंद्र'), pair(
    'The Moon is Earth’s natural satellite. It travels around Earth. We see it because sunlight reflects off its surface and reaches our eyes.',
    'चंद्र हा पृथ्वीचा नैसर्गिक उपग्रह आहे. तो पृथ्वीभोवती फिरतो. सूर्याचा प्रकाश चंद्राच्या पृष्ठभागावरून परावर्तित होऊन आपल्या डोळ्यांपर्यंत पोहोचतो. त्यामुळे आपल्याला चंद्र दिसतो.')),
  object('satellite', pair('Artificial satellite', 'कृत्रिम उपग्रह'), pair(
    'People make artificial satellites and put them in orbit around Earth or another body in space. Different satellites do different jobs. This one has solar panels.',
    'माणसे कृत्रिम उपग्रह बनवून पृथ्वीभोवती किंवा दुसऱ्या खगोलीय वस्तूभोवती कक्षेत सोडतात. वेगवेगळे उपग्रह वेगवेगळी कामे करतात. चित्रातील उपग्रहाला सौर पटले आहेत.')),
  object('asteroid', pair('Asteroid', 'लघुग्रह'), pair(
    'An asteroid is a small rocky or metallic body orbiting the Sun. Many asteroids are in the main asteroid belt between Mars and Jupiter.',
    'लघुग्रह हा सूर्याभोवती फिरणारा खडक किंवा धातूपासून बनलेला छोटा खगोलीय पिंड आहे. अनेक लघुग्रह मंगळ आणि गुरू यांच्या दरम्यानच्या मुख्य लघुग्रह पट्ट्यात आहेत.')),
  object('comet', pair('Comet', 'धूमकेतू'), pair(
    'A comet contains ice, dust and rock. Near the Sun it releases gas and dust that may form a glowing cloud and tails. The tails usually point away from the Sun.',
    'धूमकेतूमध्ये बर्फ, धूळ आणि खडक असतात. सूर्याजवळ आल्यावर त्यातून बाहेर पडणाऱ्या वायू आणि धुळीमुळे चमकणारा ढग आणि शेपट्या तयार होऊ शकतात. शेपट्या सहसा सूर्याच्या विरुद्ध दिशेला पसरतात.')),
]);

export type ObjectId = typeof objects[number]['id'];
export const groups = Object.freeze(['A', 'B', 'C'] as const);
export type Group = typeof groups[number];

export function findObject(value: unknown) {
  return objects.find(item => item.id === value);
}
