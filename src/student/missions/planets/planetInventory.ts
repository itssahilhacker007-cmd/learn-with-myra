export const pair = (en: string, mr: string) => Object.freeze({ en, mr });
export type Language = keyof ReturnType<typeof pair>;
type Text = ReturnType<typeof pair>;

export const types = Object.freeze({
  rocky: pair('Rocky planet', 'खडकाळ ग्रह'),
  gas: pair('Gas giant', 'वायुरूप महाग्रह'),
  ice: pair('Ice giant', 'हिम महाग्रह'),
});

// Approximate mean body diameters for this teaching model, with Earth = 1.
// Rings never contribute to the body diameter.
function planet<Id extends string>(id: Id, order: number, type: keyof typeof types, diameter: number,
  name: Text, description: Text, feature: Text) {
  return Object.freeze({ id, order, type, diameter, name, description, feature });
}

export const planets = Object.freeze([
  planet('mercury', 1, 'rocky', 0.383, pair('Mercury', 'बुध'),
    pair('Mercury is the closest planet to the Sun and the smallest of the eight planets.',
      'बुध हा सूर्याच्या सर्वात जवळचा आणि आठ ग्रहांपैकी सर्वात लहान ग्रह आहे.'),
    pair('Look for craters on its rocky surface.', 'त्याच्या खडकाळ पृष्ठभागावरील खड्डे पाहा.')),
  planet('venus', 2, 'rocky', 0.950, pair('Venus', 'शुक्र'),
    pair('Venus is second from the Sun. Its thick atmosphere traps heat. Its surface is extremely hot, the hottest of all eight planets.',
      'शुक्र हा सूर्यापासून दुसरा ग्रह आहे. त्याचे दाट वातावरण उष्णता अडवते. त्यामुळे त्याचा पृष्ठभाग खूप गरम असतो. आठ ग्रहांमध्ये त्याच्या पृष्ठभागाचे तापमान सर्वात जास्त आहे.'),
    pair('Venus looks bright because it reflects sunlight. Notice its layers of clouds.',
      'शुक्र सूर्यप्रकाश परावर्तित करतो म्हणून तेजस्वी दिसतो. त्याचे ढगांचे थर पाहा.')),
  planet('earth', 3, 'rocky', 1, pair('Earth', 'पृथ्वी'),
    pair('Earth is third from the Sun. It has plenty of liquid water on its surface.',
      'पृथ्वी हा सूर्यापासून तिसरा ग्रह आहे. तिच्या पृष्ठभागावर भरपूर पाणी द्रवरूपात आहे.'),
    pair('Earth is the only planet currently known to support life. Look for oceans, land and clouds.',
      'आजवर केवळ पृथ्वीवरच जीवसृष्टी असल्याचे आपल्याला माहीत आहे. महासागर, जमीन आणि ढग पाहा.')),
  planet('mars', 4, 'rocky', 0.532, pair('Mars', 'मंगळ'),
    pair('Mars is a rocky planet, fourth from the Sun.', 'मंगळ हा सूर्यापासून चौथा ग्रह आहे. तो खडकाळ आहे.'),
    pair('Iron oxides in the surface material help give Mars its reddish colour.',
      'मंगळाच्या पृष्ठभागावरील लोहाच्या ऑक्साइडांमुळे त्याला लालसर रंग येतो.')),
  planet('jupiter', 5, 'gas', 10.97, pair('Jupiter', 'गुरू'),
    pair('Jupiter is fifth from the Sun. This gas giant is the largest planet in the Solar System.',
      'गुरू हा सूर्यापासून पाचवा ग्रह आहे. हा वायुरूप महाग्रह सूर्यमालेतील सर्वात मोठा ग्रह आहे.'),
    pair('Look for broad cloud bands and large storms.', 'ढगांचे रुंद पट्टे आणि मोठी वादळे पाहा.')),
  planet('saturn', 6, 'gas', 9.14, pair('Saturn', 'शनी'),
    pair('Saturn is sixth from the Sun. This gas giant has prominent rings made of particles of ice and other materials.',
      'शनी हा सूर्यापासून सहावा ग्रह आहे. या वायुरूप महाग्रहाची ठळक कडी बर्फाच्या आणि इतर पदार्थांच्या कणांनी बनलेली आहेत.'),
    pair('Other planets have rings too. Can you follow a ring behind Saturn?', 'इतर काही ग्रहांनाही कडी आहेत. शनीच्या मागे जाणारे कडे दिसते का?')),
  planet('uranus', 7, 'ice', 3.98, pair('Uranus', 'युरेनस'),
    pair('Uranus is seventh from the Sun. It is an ice giant.', 'युरेनस हा सूर्यापासून सातवा ग्रह आहे. तो हिम महाग्रह आहे.'),
    pair('Its axis is tilted so much that it seems to spin on its side. The dashed line marks the axis.',
      'त्याचा अक्ष इतका कललेला आहे की तो कुशीवर वळून स्वतःभोवती फिरतो असे वाटते. तुटक रेषा हा अक्ष दाखवते.')),
  planet('neptune', 8, 'ice', 3.86, pair('Neptune', 'नेपच्यून'),
    pair('Neptune is eighth and farthest from the Sun among the eight planets. It is an ice giant.',
      'नेपच्यून हा आठवा आणि आठ ग्रहांपैकी सूर्यापासून सर्वात दूरचा ग्रह आहे. तो हिम महाग्रह आहे.'),
    pair('Powerful winds blow through its atmosphere. Look for thin clouds.', 'त्याच्या वातावरणात जोरदार वारे वाहतात. विरळ ढग पाहा.')),
]);

export type PlanetId = typeof planets[number]['id'];
export const findPlanet = (id: unknown) => planets.find(item => item.id === id);
