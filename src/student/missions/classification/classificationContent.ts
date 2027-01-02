import { pair } from './classificationObjects';

export const prompts = Object.freeze(['question', 'guide', 'example', 'another', 'reflect'] as const);
export type Prompt = typeof prompts[number];
export const guidance = Object.freeze({
  question: pair('What features do two of these objects share?', 'यातील दोन वस्तूंमध्ये कोणते साम्य दिसते?'),
  guide: pair('Choose a card. Read about the object, then look at another card.', 'एक चित्र निवडा. त्या वस्तूबद्दल वाचा. मग दुसरे चित्र पाहा.'),
  example: pair('Compare shapes, materials or how the objects move.', 'आकार, घटक किंवा हालचाल यांची तुलना करा.'),
  another: pair('Imagine sorting a box of treasures. Which feature would you use?', 'तुमच्या आवडत्या वस्तूंची पेटी उघडली आहे असे समजा. कोणता गुण पाहून गट कराल?'),
  reflect: pair('Why did you put these objects together? Could you group them another way?', 'या वस्तू एकत्र का ठेवल्या? आणखी कोणत्या पद्धतीने गट करता येतील?'),
});

export const labels = Object.freeze({
  title: pair('Cosmic Classification', 'अंतराळातील वस्तूंचे वर्गीकरण'),
  intro: pair('Welcome, explorer! Discover seven objects in space.', 'चला, अंतराळातील सात वस्तू शोधूया!'),
  goal: pair('Compare what is alike and what is different. Make groups your own way.', 'साम्य आणि फरक शोधा. तुमच्या पद्धतीने गट करा.'),
  instructions: pair('Choose a card to inspect it. Then choose a group to place or move it. You can leave cards or groups unused.',
    'माहिती वाचण्यासाठी चित्र निवडा. वस्तू ठेवण्यासाठी किंवा हलवण्यासाठी गट निवडा. काही वस्तू गटाबाहेर राहू शकतात आणि काही गट रिकामे राहू शकतात.'),
  model: pair('These are made-up examples for practice. The pictures do not show real relative sizes or distances.',
    'ही सरावासाठी तयार केलेली उदाहरणे आहेत. चित्रांतील आकार आणि अंतरे खऱ्या प्रमाणात नाहीत.'),
  collection: pair('Explore the collection', 'संग्रह पाहा'),
  selected: pair('Selected', 'निवडलेली वस्तू'),
  clear: pair('Clear selection', 'निवड रद्द करा'),
  place: pair('Place in', 'या गटात ठेवा'),
  move: pair('Move to', 'या गटात हलवा'),
  remove: pair('Return to collection', 'संग्रहात परत ठेवा'),
  A: pair('Group A', 'गट अ'), B: pair('Group B', 'गट ब'), C: pair('Group C', 'गट क'),
  unplaced: pair('Ungrouped', 'गटाबाहेर'),
  empty: pair('Empty', 'रिकामा'),
  editing: pair('Editing my groups', 'माझे गट बदलत आहे'),
  reviewing: pair('Reviewing my groups', 'माझे गट पाहत आहे'),
  review: pair('Review my groups', 'माझे गट पाहा'),
  edit: pair('Return to editing', 'पुन्हा बदल करा'),
  undo: pair('Undo last move', 'शेवटची हालचाल मागे घ्या'),
  reset: pair('Reset exploration', 'पुन्हा सुरुवात करा'),
  help: pair('Choose a thought starter', 'विचार करण्यासाठी पर्याय निवडा'),
  question: pair('Wonder', 'विचार करा'), guide: pair('Guide me', 'मार्गदर्शन'),
  example: pair('Example', 'उदाहरण'), another: pair('Another way', 'दुसरी कल्पना'),
  reflect: pair('Reflect', 'मागे वळून पाहा'), close: pair('Close prompt', 'सूचना बंद करा'),
});

export const marathiShell = {
  labels: { enter: 'सुरू करा', pause: 'थांबा', resume: 'पुढे सुरू ठेवा', complete: 'मोहीम पूर्ण करा',
    exit: 'बाहेर पडा', content: 'वस्तूंचे गट', guidance: 'मार्गदर्शन' },
  statusText: { unavailable: 'मोहीम उपलब्ध नाही.', ready: 'मोहिमेसाठी तयार.', loading: 'तयारी सुरू आहे.',
    active: 'मोहीम सुरू आहे.', paused: 'मोहीम थांबवली आहे.', completing: 'मोहीम पूर्ण होत आहे.',
    completed: 'तुम्ही ही मोहीम पूर्ण केली.', disposed: 'मोहीम बंद केली आहे.' },
};
