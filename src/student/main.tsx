import React, { useEffect, useState } from 'react';
import { createRoot } from 'react-dom/client';

declare global {
  interface Window { __MYRA_STUDENT_BOOTSTRAP__?: { capability: string } }
}

function StudentSmoke() {
  const [status, setStatus] = useState('Connecting to the student backend…');
  useEffect(() => {
    const timeout = window.setTimeout(() => setStatus('Student backend access is unavailable.'), 5000);
    const onReady = () => {
      window.clearTimeout(timeout);
      const capability = window.__MYRA_STUDENT_BOOTSTRAP__?.capability;
      delete window.__MYRA_STUDENT_BOOTSTRAP__;
      if (!capability) { setStatus('Student backend access is unavailable.'); return; }
      void fetch('/api/education/internal/smoke', {
        headers: { 'x-myra-student-launch': capability }, cache: 'no-store',
      }).then(async (response) => {
        const result = response.ok ? await response.json() as { status?: string; fixture?: string } : null;
        setStatus(result?.status === 'ok' && result.fixture === 'synthetic'
          ? 'Student application connected. Synthetic security smoke check passed.'
          : 'Student backend access is unavailable.');
      }).catch(() => setStatus('Student backend access is unavailable.'));
    };
    window.addEventListener('myra-student-ready', onReady);
    if (window.__MYRA_STUDENT_BOOTSTRAP__) onReady();
    return () => {
      window.clearTimeout(timeout);
      window.removeEventListener('myra-student-ready', onReady);
    };
  }, []);
  return <section style={{ fontFamily: 'system-ui', maxWidth: 640, margin: '12vh auto', padding: 24 }}>
    <h1>Learn with MYRA</h1>
    <p role="status">{status}</p>
    <p>This is an internal development check, not a student lesson.</p>
  </section>;
}

createRoot(document.getElementById('root')!).render(<StudentSmoke />);
