'use strict';
// Development entry only. Use the existing isolated Electron window and student server.
const {app} = require('electron');
const {randomBytes} = require('node:crypto');
const {mkdtempSync} = require('node:fs');
const {tmpdir} = require('node:os');
const path = require('node:path');
if (app.isPackaged) throw Error('Synthetic development only');
const root = mkdtempSync(path.join(tmpdir(), 'myra-synthetic-'));
app.setPath('appData', root);
app.setPath('userData', root);
app.setPath('sessionData', root);
Object.assign(process.env, {
  MYRA_STUDENT_SYNTHETIC_API: '1',
  MYRA_STUDENT_SYNTHETIC_PROVISION: '1',
  MYRA_STUDENT_SYNTHETIC_BINDING: 'integration-demo',
  MYRA_STUDENT_SYNTHETIC_IDENTITY_SECRET: randomBytes(32).toString('hex'),
  MYRA_STUDENT_SYNTHETIC_LEDGER_SECRET: randomBytes(32).toString('hex'),
});
console.log('Temporary synthetic profile', root);
require('../../electron/student-main.cjs');
