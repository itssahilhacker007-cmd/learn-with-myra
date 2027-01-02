export const pair = (en: string, mr: string) => Object.freeze({ en, mr });
export type Language = keyof ReturnType<typeof pair>;
type Text = ReturnType<typeof pair>;

function example<Id extends string>(id: Id, radius: number, offset: number, name: Text, description: Text,
  surface: Text, material: Text, outline: string, colour: string) {
  return Object.freeze({ id, radius, offset, name, description, surface, material, outline, colour });
}

// Local fictional teaching examples. The material is given, never inferred from the drawing.
export const asteroids = Object.freeze([
  example('asteroid-a', 120, 0, pair('Asteroid A', 'लघुग्रह अ'),
    pair('A jagged body with a wide middle.', 'मध्यभागी रुंद असलेला खडबडीत पिंड.'),
    pair('Look for a round crater and smaller pits.', 'गोल विवर आणि छोटे खड्डे पाहा.'),
    pair('Mostly rock', 'मुख्यतः खडक'),
    'M-84 -8L-58 -49 -28 -46 -6 -64 56 -42 82 -12 67 38 21 61 -38 49 -75 26Z', '#c99467'),
  example('asteroid-b', 135, 108, pair('Asteroid B', 'लघुग्रह ब'),
    pair('A long, narrow body with a pointed end.', 'एका टोकाला निमुळता असलेला लांबट पिंड.'),
    pair('Several ridges cross its surface.', 'पृष्ठभागावर अनेक उंचवटे दिसतात.'),
    pair('Rich in metal', 'धातूचे प्रमाण जास्त'),
    'M-94 8L-52 -32 19 -49 74 -31 91 10 61 34 7 45 -56 32Z', '#a6bccd'),
  example('asteroid-c', 150, 216, pair('Asteroid C', 'लघुग्रह क'),
    pair('A dark, uneven body with a flat base.', 'सपाट तळ असलेला गडद रंगाचा ओबडधोबड पिंड.'),
    pair('A broad hollow sits beside a smaller one.', 'मोठ्या खोलगट भागाशेजारी एक छोटा खड्डा आहे.'),
    pair('Rich in carbon', 'कार्बनचे प्रमाण जास्त'),
    'M-68 -29L-37 -68 13 -60 45 -32 70 -20 72 30 48 58 -44 58 -77 21Z', '#706b80'),
  example('asteroid-d', 165, 324, pair('Asteroid D', 'लघुग्रह ड'),
    pair('Two rounded ends meet at a narrow waist.', 'दोन गोलसर टोके निमुळत्या मध्यभागी जोडलेली आहेत.'),
    pair('Notice the rough patches on both ends.', 'दोन्ही टोकांवरील खडबडीत भाग पाहा.'),
    pair('A mixture of rock and metal', 'खडक आणि धातू यांचे मिश्रण'),
    'M-88 -8Q-76 -75 -25 -43L0 -24Q50 -66 83 -21L86 15Q58 58 13 32L-9 24Q-51 79 -88 26Z', '#be968c'),
]);

export type AsteroidId = typeof asteroids[number]['id'];
export const findAsteroid = (id: unknown) => asteroids.find(item => item.id === id);
