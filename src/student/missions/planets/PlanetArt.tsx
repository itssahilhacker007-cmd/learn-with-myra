import React, { useId } from 'react';
import type { PlanetId } from './planetInventory';

const colours: Record<PlanetId, string> = {
  mercury: '#a4a1a0', venus: '#efc27f', earth: '#368ecd', mars: '#d76b47',
  jupiter: '#f1cfaa', saturn: '#f4d48e', uranus: '#86e4dc', neptune: '#4271db',
};

// Details use a local radius of 100. Only these details are clipped to the disk.
function markings(id: PlanetId) {
  switch (id) {
    case 'mercury': return <g fill="#716d71" stroke="#ccc7bd" strokeWidth="4">
      <circle cx="-38" cy="-32" r="25"/><circle cx="38" cy="-45" r="12"/>
      <circle cx="28" cy="31" r="30"/><circle cx="-52" cy="43" r="11"/>
    </g>;
    case 'venus': return <g fill="none" strokeLinecap="round" transform="rotate(-24)">
      <path d="M-112 -59Q-24 -16 104 -54M-110 14Q-33 53 109 12" stroke="#fff0b7" strokeWidth="24"/>
      <path d="M-100 -28Q-20 15 110 -20M-94 53Q0 87 97 46" stroke="#ce8f53" strokeWidth="12"/>
    </g>;
    case 'earth': return <>
      <path fill="#83ce97" d="M-99 -42L-61 -83 -12 -73 -21 -52 -43 -47 -37 -19 -55 1 -77 -12Z
        M-47 5L-15 10 4 31 -18 51 -39 88 -47 40 -59 17Z
        M9 -52L54 -80 97 -41 78 -24 59 -31 48 -7 33 -29 7 -24Z M20 -18L58 -9 72 13 38 55 24 22 8 9Z"/>
      <path d="M-92 -46Q-47 -26 2 -45M5 66Q46 47 91 55M-53 -1L-19 -5" stroke="white" strokeWidth="9" fill="none"/>
    </>;
    case 'mars': return <>
      <path d="M-100 -70Q-51 -62 -17 -23L17 -29 55 -5 108 -13 63 28 26 19 -7 40 -68 17Z" fill="#aa4536"/>
      <path d="M-70 -91Q-10 -64 78 -89V-106H-70Z" fill="#ffe0c5"/>
      <path d="M-72 43L-19 53 12 44 55 54" stroke="#ed9c69" strokeWidth="11" fill="none"/>
    </>;
    case 'jupiter': return <>
      <path d="M-110 -55H110M-110 17H110M-110 69H110" stroke="#b97155" strokeWidth="24"/>
      <path d="M-105 -24Q-46 -16 4 -24T111 -24M-110 47H110" stroke="#fff1cd" strokeWidth="14" fill="none"/>
      <ellipse cx="32" cy="29" rx="32" ry="17" fill="#c45938" stroke="#ffdaae" strokeWidth="6"/>
      <path d="M12 31Q28 19 51 29" stroke="#faad77" strokeWidth="5" fill="none"/>
    </>;
    case 'saturn': return <g transform="rotate(-18)" fill="none">
      <path d="M-110 -51Q0 -28 110 -51M-110 37Q0 61 110 37" stroke="#d3a66c" strokeWidth="20"/>
      <path d="M-110 -12Q0 10 110 -12" stroke="#ffe8ad" strokeWidth="13"/>
    </g>;
    case 'uranus': return <path d="M-48 -110Q-25 -4 -64 108M31 -110Q53 0 13 110"
      fill="none" stroke="#bcf3ea" strokeWidth="15"/>;
    case 'neptune': return <g fill="none" strokeLinecap="round">
      <path d="M-104 -35Q-8 7 103 -32M-87 49Q9 73 93 29" stroke="#274eac" strokeWidth="21"/>
      <path d="M-69 -40Q-30 -20 0 -28M17 22Q50 17 74 3" stroke="#afdcff" strokeWidth="8"/>
    </g>;
  }
}

function Rings({ front }: { front: boolean }) {
  const arc = front ? '0 0 0' : '0 0 1';
  return <g transform="rotate(-18)" fill="none" data-rings={front ? 'front' : 'back'}>
    <path d={'M-166 0A166 36 ' + arc + ' 166 0'} stroke="#edd4ac" strokeWidth="24"/>
    <path d={'M-143 0A143 28 ' + arc + ' 143 0'} stroke="#c29e86" strokeWidth="10"/>
  </g>;
}

export function PlanetBody({ id, diameter, x, y }: { id: PlanetId; diameter: number; x: number; y: number }) {
  const clip = useId(), shade = useId();
  const r = diameter / 2;
  const scale = 'scale(' + diameter / 200 + ')';
  return <g transform={'translate(' + x + ' ' + y + ')'}>
    <defs>
      <clipPath id={clip}><circle r={r}/></clipPath>
      <radialGradient id={shade} cx=".32" cy=".26" r=".79">
        <stop stopColor="#fff" stopOpacity=".24"/>
        <stop offset=".55" stopColor="#132849" stopOpacity="0"/>
        <stop offset="1" stopColor="#0b1730" stopOpacity=".65"/>
      </radialGradient>
    </defs>
    {id === 'saturn' && <g transform={scale}><Rings front={false}/></g>}
    <circle data-planet-body={id} r={r} fill={colours[id]}/>
    <g clipPath={'url(#' + clip + ')'}>
      <g transform={scale}>{markings(id)}</g>
      <rect x={-r} y={-r} width={diameter} height={diameter} fill={'url(#' + shade + ')'}/>
    </g>
    {id === 'saturn' && <g transform={scale}><Rings front/></g>}
    {id === 'uranus' && <g transform={scale}>
      <path d="M-124 -17L124 17" stroke="#172B43" strokeWidth="9"/>
      <path d="M-124 -17L124 17" stroke="#fff" strokeWidth="5" strokeDasharray="13 8"/>
    </g>}
  </g>;
}

export function PlanetArt({ id }: { id: PlanetId }) {
  const width = id === 'saturn' ? 380 : 260;
  return <svg viewBox={'0 0 ' + width + ' 240'} aria-hidden="true" focusable="false">
    <PlanetBody id={id} diameter={200} x={width/2} y={120}/>
  </svg>;
}
