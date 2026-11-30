'use strict';
const assert = require('node:assert/strict');
const { test } = require('node:test');
const fs = require('node:fs');
const path = require('node:path');
const { studentWindowOptions, isAllowedNavigation, restrictStudentWindow, denyStudentPermissions } = require('./student-main.cjs');

test('student window has no Node, preload or privileged IPC', () => {
  const prefs = studentWindowOptions('persist:myra-student').webPreferences;
  assert.equal(prefs.contextIsolation, true);
  assert.equal(prefs.sandbox, true);
  assert.equal(prefs.nodeIntegration, false);
  assert.equal(prefs.preload, undefined);
  const source = fs.readFileSync(path.join(__dirname, 'student-main.cjs'), 'utf8');
  assert.doesNotMatch(source, /ipcMain|desktopCapturer|shell\.openExternal|desktop_agent|['"]server\.cjs['"]/);
});

test('navigation and new windows are restricted', () => {
  const handlers = new Map();
  let openHandler;
  const win = { webContents: {
    setWindowOpenHandler: (fn) => { openHandler = fn; },
    on: (name, fn) => handlers.set(name, fn),
  } };
  const origin = 'http://127.0.0.1:47131';
  restrictStudentWindow(win, origin);
  assert.equal(openHandler({ url: 'https://example.com' }).action, 'deny');
  assert.equal(isAllowedNavigation(`${origin}/`, origin), true);
  assert.equal(isAllowedNavigation('https://example.com', origin), false);
  let denied = false;
  handlers.get('will-navigate')({ preventDefault: () => { denied = true; } }, 'https://example.com');
  assert.equal(denied, true);
  denied = false;
  handlers.get('will-attach-webview')({ preventDefault: () => { denied = true; } });
  assert.equal(denied, true);
});

test('all permission requests and display capture are denied', () => {
  let requestHandler, checkHandler, displayHandler;
  denyStudentPermissions({
    setPermissionRequestHandler: (fn) => { requestHandler = fn; },
    setPermissionCheckHandler: (fn) => { checkHandler = fn; },
    setDisplayMediaRequestHandler: (fn) => { displayHandler = fn; },
  });
  for (const permission of ['media', 'microphone', 'display-capture', 'camera']) {
    requestHandler(null, permission, (allowed) => assert.equal(allowed, false));
    assert.equal(checkHandler(null, permission), false);
  }
  displayHandler({}, (selection) => assert.deepEqual(selection, {}));
});
