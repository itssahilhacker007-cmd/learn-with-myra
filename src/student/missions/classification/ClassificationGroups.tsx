import React from 'react';
import { labels } from './classificationContent';
import { groups } from './classificationObjects';
import { membersOf } from './classificationState';
import type { BoardProps } from './ObjectCollection';

export function ClassificationGroups({ lang, draft }: Pick<BoardProps, 'lang' | 'draft'>) {
  return <section>
    <h3 role="heading" aria-live="polite">{draft.review ? labels.reviewing[lang] : labels.editing[lang]}</h3>
    <div className="cosmic-groups">
      {[...groups, null].map(group => {
        const items = membersOf(draft, group);
        return <section key={group ?? 'unplaced'}>
          <h4>{labels[group ?? 'unplaced'][lang]} · {items.length}</h4>
          {items.length ? <ul>{items.map(item => <li key={item.id}>{item.name[lang]}</li>)}</ul>
            : <p>{labels.empty[lang]}</p>}
        </section>;
      })}
    </div>
  </section>;
}
