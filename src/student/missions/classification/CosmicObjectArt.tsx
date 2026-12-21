import React from 'react';
import type { ObjectId } from './classificationObjects';

function illustration(id: ObjectId) {
  switch (id) {
    case 'sun': return <>
      {Array.from({ length: 12 }, (_, n) => <path key={n} d="M0 -28V-35" transform={'rotate(' + n * 30 + ')'}
        stroke="#ffb049" strokeWidth="4" strokeLinecap="round"/>)}
      <circle r="23" fill="#ffb049"/><circle cx="-3" cy="-3" r="19" fill="#ffe083"/>
      <path d="M-14 -6Q-10 -15 0 -15" stroke="#fff5d8" strokeWidth="4" fill="none"/>
    </>;
    case 'earth': return <>
      <circle r="29" fill="#53afd6" stroke="#bde6ff" strokeWidth="2"/>
      <path fill="#9de1a6" d="M-28 -5Q-24 -23 -6 -27L2 -15 -9 -11 -7 -4 -15 1Z M-9 4L9 8 4 17 -7 26 -5 14Z M12 -23Q27 -13 27 4L19 12 17 -2 5 -9Z"/>
      <path d="M-18 -13Q-7 -19 3 -13M9 15L19 13" stroke="white" strokeWidth="3" fill="none"/>
    </>;
    case 'saturn': return <g transform="rotate(-22)">
      <ellipse rx="42" ry="10" stroke="#cab5a2" strokeWidth="5" fill="none"/>
      <circle r="24" fill="#ffcc8e"/>
      <path d="M-20 -12Q0 -5 20 -12M-19 13Q0 18 19 13" fill="none" stroke="#c68961" strokeWidth="5"/>
      <path d="M-42 0A42 10 0 0 0 42 0" fill="none" stroke="#fff0c2" strokeWidth="6"/>
    </g>;
    case 'moon': return <>
      <circle r="28" fill="#c6d2e2"/><path d="M0 -28A28 28 0 0 0 0 28Q-32 0 0 -28" fill="#899bb4"/>
      <g fill="#92a5bc"><circle cx="8" cy="-10" r="9"/><circle cx="-6" cy="11" r="6"/><circle cx="15" cy="9" r="4"/></g>
    </>;
    case 'satellite': return <g transform="rotate(22)">
      <path d="M-38 -12H38V12H-38Z" fill="#427ab0" stroke="#b1ddff" strokeWidth="2"/>
      <path d="M-38 0H38M-25 -12V12M25 -12V12" stroke="#c5efff" strokeWidth="2"/>
      <rect x="-11" y="-16" width="22" height="32" rx="4" fill="#ffcb74"/>
      <path d="M-14 -27Q0 -5 14 -27ZM0 -27V-34" fill="#faf8f2" stroke="white" strokeWidth="2"/>
    </g>;
    case 'asteroid': return <>
      <path d="M-34 -3L-21 -23 -3 -29 12 -19 29 -15 34 5 15 24 -9 27 -30 14Z" fill="#ba9482"/>
      <path d="M-30 14L-13 4 4 15 20 8 29 -15 34 5 15 24 -9 27Z" fill="#805f5b"/>
      <path d="M-21 -23L-3 -29 12 -19 -8 -12 -34 -3Z" fill="#f9d5a5"/>
      <circle cx="6" cy="-3" r="7" fill="#755856"/>
    </>;
    case 'comet': return <>
      <path d="M-20 -3Q-4 -21 44 -30L-9 8Z" fill="#9cd9ff"/>
      <path d="M-17 5Q9 -6 44 3Q7 3 -15 22Z" fill="#80e0ce"/>
      <circle cx="-21" cy="11" r="21" fill="#9cd9ff" opacity=".3"/>
      <circle cx="-21" cy="11" r="14" fill="#def9ff"/><circle cx="-24" cy="13" r="7" fill="white"/>
    </>;
  }
}

// No fragment references or shared IDs. The parent button supplies the name.
export function CosmicObjectArt({ id }: { id: ObjectId }) {
  return <svg viewBox="-50 -40 100 80" aria-hidden="true" focusable="false">{illustration(id)}</svg>;
}
