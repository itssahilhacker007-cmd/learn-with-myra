import React, { useId } from 'react';
import { labels } from './asteroidContent';
import type { PanelProps } from './AsteroidInspection';

export function AsteroidComparison({ lang, draft, act }: PanelProps) {
  const panel = useId();
  return <section>
    <div className="mission-actions">
      <button type="button" aria-expanded={draft.comparison} aria-controls={panel}
        onClick={() => act('compare')}>{labels.compare[lang]}</button>
    </div>
    <div id={panel} hidden={!draft.comparison}>
      {draft.comparison && <div className="asteroid-facts">
        <p>{labels.both[lang]}</p>
        <p>{labels.activity[lang]}</p>
      </div>}
    </div>
  </section>;
}
