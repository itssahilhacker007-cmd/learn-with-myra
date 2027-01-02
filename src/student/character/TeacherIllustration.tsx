import React from 'react';

// The bundled placeholder has no external resources or asynchronous lifetime.
export function TeacherIllustration({ decorative = false }: { decorative?: boolean }) {
  return <svg viewBox="0 0 220 150" focusable="false"
      aria-hidden={decorative || undefined} role={decorative ? undefined : 'img'}
      aria-label={decorative ? undefined : 'Temporary illustration of MISS. MYRA holding an open book'}>
      <circle cx="110" cy="78" r="67" fill="#f3cf81"/>
      <g fill="none" stroke="#d1e3cf" strokeWidth="2">
        <path d="M22 45q10 0 10-10 0 10 10 10-10 0-10 10 0-10-10-10ZM177 88l9-14 9 14Z"/>
        <circle cx="182" cy="36" r="5"/><path d="M17 106l13-4m-10 13 10-5"/>
      </g>
      <path d="M65 91q-6-64 44-69 48-3 48 72l-14 24H78Z" fill="#233940"/>
      <path d="M55 144q5-40 43-46h24q37 5 43 46" fill="#c27455"/>
      <path d="M98 89v14q11 13 24 0V88" fill="#b67451"/>
      <path d="M80 58q17-3 33-23 8 17 28 22v15q-2 27-30 28-28-2-31-29Z" fill="#e8ad80"/>
      <g fill="none" stroke="#29393a" strokeWidth="3">
        <rect x="82" y="61" width="22" height="14" rx="6"/><rect x="116" y="61" width="22" height="14" rx="6"/>
        <path d="M104 65q6-4 12 0m-13 18q7 6 14 0"/>
      </g>
      <path d="M67 109q20-6 43 5 22-11 43-5l-5 30q-17-3-38 5-21-8-38-5Z" fill="#fff4d9" stroke="#275650" strokeWidth="3"/>
      <path d="M110 115v25" stroke="#b0a582" strokeWidth="2"/>
    </svg>;
}
