import React, { useEffect, useState } from 'react';

declare global {
  interface Window { __MYRA_STUDENT_BOOTSTRAP__?: { capability: string } }
}

const messages = {
  connecting: 'Connecting to the student backend…',
  connected: 'Student application connected. Synthetic security smoke check passed.',
  unavailable: 'Student backend access is unavailable.',
};

export function observeStudentConnection(setState: (state: keyof typeof messages) => void) {
  const controller = new AbortController();
  let active = true;
  let started = false;
  let waitExpired = false;
  function finish(result: keyof typeof messages) {
    if (!active) return;
    active = false;
    window.clearTimeout(timer);
    window.removeEventListener('myra-student-ready', onReady);
    setState(result);
  }
  async function onReady() {
    if (!active || started) return;
    started = true;
    window.clearTimeout(timer);
    timer = window.setTimeout(() => {
      controller.abort();
      finish('unavailable');
    }, 5000);
    const capability = window.__MYRA_STUDENT_BOOTSTRAP__?.capability;
    delete window.__MYRA_STUDENT_BOOTSTRAP__;
    if (!capability) { finish('unavailable'); return; }
    if (waitExpired) setState('connecting');
    try {
      const response = await fetch('/api/education/internal/smoke', {
        headers: { 'x-myra-student-launch': capability }, cache: 'no-store', signal: controller.signal,
      });
      const body = response.ok ? await response.json() : null;
      finish(body?.status === 'ok' && body.fixture === 'synthetic' ? 'connected' : 'unavailable');
    } catch {
      finish('unavailable');
    }
  }
  // A delayed launch may still deliver its one-use capability after this notice.
  let timer = window.setTimeout(() => {
    waitExpired = true;
    setState('unavailable');
  }, 5000);
  window.addEventListener('myra-student-ready', onReady);
  if (window.__MYRA_STUDENT_BOOTSTRAP__) void onReady();
  return () => {
    active = false;
    window.clearTimeout(timer);
    window.removeEventListener('myra-student-ready', onReady);
    controller.abort();
  };
}

export function StudentConnectionStatus() {
  const [state, setState] = useState<keyof typeof messages>('connecting');
  useEffect(() => observeStudentConnection(setState), []);
  return <p className={'connection ' + state} role="status">{messages[state]}</p>;
}
