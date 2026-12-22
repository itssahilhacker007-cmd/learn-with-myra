import { pair } from './challengeExamples';

export const copy = Object.freeze({
  title: pair('Final Challenge','अंतिम आव्हान'),
  welcome: pair('Welcome, explorer! Try choosing and reviewing space topics.', 'चला, अंतराळातील विषय निवडून आपल्या निवडी पुन्हा पाहूया!'),
  instructions: pair('Pick an option or skip a card. You can change your mind anytime.', 'पर्याय निवडा किंवा पुढे जा. तुम्ही नंतरही निवड बदलू शकता.'),
  notice: pair('This is a practice preview. Your choices are not graded or saved.', 'हे सरावाचे प्रात्यक्षिक आहे. तुमच्या निवडींना गुण दिले जाणार नाहीत आणि त्या जतन केल्या जाणार नाहीत.'),
  topics: pair('Explore these space topics','अंतराळातील हे विषय पाहा'),
  card: pair('Card','कार्ड'), jump: pair('Go to a card','कार्ड निवडा'),
  previous: pair('Previous','मागे'), next: pair('Next','पुढे'),
  mark: pair('Review later','नंतर पाहा'), marked: pair('Marked for review','नंतर पाहण्यासाठी खूण केली आहे'),
  clear: pair('Clear selection','निवड काढा'), reset: pair('Reset preview','प्रात्यक्षिक पुन्हा सुरू करा'),
  review: pair('Review my choices','माझ्या निवडी पाहा'), summary: pair('My temporary choices','माझ्या तात्पुरत्या निवडी'),
  empty: pair('No choice yet','अजून निवड केलेली नाही'), revisit: pair('Revisit','पुन्हा पाहा'),
  edit: pair('Continue exploring','पुढे पाहूया'),
});

export const marathiShell = {
  labels: { enter: 'सुरू करा', pause: 'थांबा', resume: 'पुढे सुरू ठेवा', complete: 'प्रात्यक्षिक संपवा',
    exit: 'बाहेर पडा', content: 'सरावाचे प्रात्यक्षिक', guidance: 'मार्गदर्शन' },
  statusText: { unavailable: 'प्रात्यक्षिक उपलब्ध नाही.', ready: 'प्रात्यक्षिकासाठी तयार.', loading: 'तयारी सुरू आहे.',
    active: 'प्रात्यक्षिक सुरू आहे.', paused: 'प्रात्यक्षिक थांबवले आहे.', completing: 'प्रात्यक्षिक संपत आहे.',
    completed: 'प्रात्यक्षिक संपले.', disposed: 'प्रात्यक्षिक बंद केले आहे.' },
};
