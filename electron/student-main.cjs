'use strict';

const { randomBytes } = require('node:crypto');
const { spawn } = require('node:child_process');
const fs = require('node:fs');
const http = require('node:http');
const net = require('node:net');
const path = require('node:path');

const APP_ROOT = path.join(__dirname, '..');
const SERVER_ENTRY = path.join(APP_ROOT, 'dist', 'student-server.cjs');

function studentWindowOptions(partition) {
  return {
    width: 1000, height: 700, title: 'Learn with MYRA — Student',
    webPreferences: {
      partition, contextIsolation: true, sandbox: true, nodeIntegration: false,
      webSecurity: true, devTools: false,
    },
  };
}

function isAllowedNavigation(url, origin) {
  return url === `${origin}/` || url === `${origin}/student.html`;
}

function restrictStudentWindow(win, origin) {
  win.webContents.setWindowOpenHandler(() => ({ action: 'deny' }));
  win.webContents.on('will-navigate', (event, url) => {
    if (!isAllowedNavigation(url, origin)) event.preventDefault();
  });
  win.webContents.on('will-attach-webview', (event) => event.preventDefault());
}

function denyStudentPermissions(ses) {
  ses.setPermissionRequestHandler((_contents, _permission, callback) => callback(false));
  ses.setPermissionCheckHandler(() => false);
  if (typeof ses.setDisplayMediaRequestHandler === 'function') {
    ses.setDisplayMediaRequestHandler((_request, callback) => callback({}));
  }
}

function freeLoopbackPort() {
  return new Promise((resolve, reject) => {
    const probe = net.createServer();
    probe.once('error', reject);
    probe.listen(0, '127.0.0.1', () => {
      const address = probe.address();
      probe.close(() => resolve(address.port));
    });
  });
}

function probeBackend(origin, capability) {
  return new Promise((resolve) => {
    const request = http.get(`${origin}/api/education/internal/smoke`, {
      headers: { 'x-myra-student-launch': capability }, timeout: 1000,
    }, (response) => { response.resume(); resolve(response.statusCode === 200); });
    request.on('error', () => resolve(false));
    request.on('timeout', () => { request.destroy(); resolve(false); });
  });
}

async function waitForBackend(origin, capability, child) {
  for (let i = 0; i < 50; i++) {
    if (child.exitCode !== null) throw new Error('Student backend exited before startup.');
    if (await probeBackend(origin, capability)) return;
    await new Promise((resolve) => setTimeout(resolve, 100));
  }
  throw new Error('Student backend did not start.');
}

async function startStudentApp() {
  const { app, BrowserWindow, session } = require('electron');
  app.setName('Learn with MYRA Student');
  app.setPath('userData', path.join(app.getPath('appData'), 'Learn with MYRA Student'));
  await app.whenReady();

  if (!fs.existsSync(SERVER_ENTRY)) throw new Error('Student backend bundle is missing. Run npm run build:student.');
  const capability = randomBytes(32).toString('hex');
  const port = await freeLoopbackPort();
  const origin = `http://127.0.0.1:${port}`;
  const child = spawn(process.execPath, [SERVER_ENTRY], {
    cwd: APP_ROOT, windowsHide: true, stdio: 'ignore',
    env: {
      ...process.env, ELECTRON_RUN_AS_NODE: '1', MYRA_STUDENT_RUN: '1',
      MYRA_STUDENT_PORT: String(port), MYRA_STUDENT_CAPABILITY: capability,
      MYRA_STUDENT_DATA_DIR: app.getPath('userData'),
    },
  });
  let stopping = false;
  const stopBackend = () => { if (!stopping) { stopping = true; child.kill(); } };
  app.on('before-quit', stopBackend);
  child.on('exit', () => { if (!stopping) app.quit(); });
  try {
    await waitForBackend(origin, capability, child);
    const partition = 'persist:myra-student';
    const ses = session.fromPartition(partition);
    denyStudentPermissions(ses);
    const win = new BrowserWindow(studentWindowOptions(partition));
    restrictStudentWindow(win, origin);
    win.webContents.on('did-finish-load', () => {
      const injection = `Object.defineProperty(window, '__MYRA_STUDENT_BOOTSTRAP__', {value:${JSON.stringify({ capability })}, configurable:true}); window.dispatchEvent(new Event('myra-student-ready'));`;
      void win.webContents.executeJavaScript(injection).then(async () => {
        // Opt-in internal runtime probe. Writes only status and capability-free results.
        if (!process.env.MYRA_STUDENT_SMOKE_REPORT) return;
        const result = await win.webContents.executeJavaScript(`(async () => {
          let status = '';
          for (let i = 0; i < 50; i++) {
            status = document.querySelector('[role="status"]')?.textContent || '';
            if (status.includes('connected') || status.includes('unavailable')) break;
            await new Promise(resolve => setTimeout(resolve, 100));
          }
          const denied = await fetch('/api/education/internal/smoke');
          return { status, unauthorizedStatus: denied.status, nodeRequire: typeof require, companionBridge: typeof window.myraa };
        })()`);
        fs.writeFileSync(process.env.MYRA_STUDENT_SMOKE_REPORT, JSON.stringify(result));
        app.quit();
      }).catch(() => app.quit());
    });
    win.on('closed', () => app.quit());
    await win.loadURL(`${origin}/`);
  } catch (error) {
    stopBackend();
    throw error;
  }
}

module.exports = { studentWindowOptions, isAllowedNavigation, restrictStudentWindow, denyStudentPermissions, startStudentApp };

if (process.versions.electron) {
  startStudentApp().catch((error) => {
    console.error('Student application startup failed:', error instanceof Error ? error.message : String(error));
    const { app, dialog } = require('electron');
    dialog.showErrorBox('Student backend unavailable', 'The student application could not start its local backend. Please try again.');
    app.quit();
  });
}
