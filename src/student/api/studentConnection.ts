import { createEducationClient, type EducationClient } from './educationClient';

declare global {
  interface Window { __MYRA_STUDENT_BOOTSTRAP__?: { capability: string } }
}

export type ConnectionState = 'connecting' | 'connected' | 'unavailable';

export function observeStudentConnection(setState: (state: ConnectionState, client?: EducationClient) => void) {
  const controller = new AbortController();
  let active = true;
  let started = false;
  let waitExpired = false;
  function finish(result: ConnectionState, client?: EducationClient) {
    if (!active) return;
    active = false;
    window.clearTimeout(timer);
    window.removeEventListener('myra-student-ready', onReady);
    setState(result, client);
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
        headers: { 'x-myra-student-launch': capability }, method: 'GET', mode: 'same-origin', redirect: 'error', cache: 'no-store', signal: controller.signal,
      });
      const body = response.ok ? await response.json() : null;
      if (body?.status === 'ok' && body.fixture === 'synthetic') {
        finish('connected', createEducationClient(capability, controller.signal));
      } else {
        finish('unavailable');
      }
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
