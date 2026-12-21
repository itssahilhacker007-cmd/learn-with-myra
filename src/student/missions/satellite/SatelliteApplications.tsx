import React from 'react';
import { applications, examples, explanations, labels, type Application, type Language } from './satelliteContent';

const icons = {
  communication: 'M3 7Q2 22 17 21ZM10 14L17 7M14 4Q22 4 21 12M14 8Q18 8 17 12',
  weather: 'M6 17a4 4 0 0 1 0-8 6 6 0 0 1 12 1 3.5 3.5 0 0 1 0 7ZM9 19l-1 2m6-2-1 2',
  navigation: 'M12 22Q4 14 4 10a8 8 0 1 1 16 0q0 4-8 12ZM15 10a3 3 0 1 1-6 0 3 3 0 1 1 6 0',
};

interface Props {
  lang: Language;
  selected: Application;
  select: (key: Application) => void;
}

export function SatelliteApplications({ lang, selected, select }: Props) {
  return <fieldset>
    <legend>{labels.jobs[lang]}</legend>
    <p>{labels.separate[lang]}</p>
    <div className="mission-actions">
      {applications.map(key => <button type="button" key={key} aria-pressed={selected === key}
        onClick={() => select(key)}>
        <svg width="24" height="24" viewBox="0 0 24 24" fill="none" stroke="currentColor"
          strokeWidth="1.7" aria-hidden="true" focusable="false"><path d={icons[key]}/></svg>
        {labels[key][lang]}
      </button>)}
    </div>
    <div role="status" aria-atomic="true">
      <p>{explanations[selected][lang]}</p>
      <p><strong>{labels.exampleLabel[lang]}</strong> · {examples[selected][lang]}</p>
    </div>
  </fieldset>;
}
