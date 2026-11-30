import assert from 'node:assert/strict';
import { after, before, test } from 'node:test';
import { createConnection } from 'node:net';
import { request as httpRequest } from 'node:http';
import { createStudentServer, type StudentServer } from './studentServer';

const capability = 'a'.repeat(64);
let student: StudentServer;
let origin: string;

before(async () => {
  student = createStudentServer({ port: 0, capability });
  origin = await student.listen();
});
after(async () => { await student.close(); });

const smoke = () => `${origin}/api/education/internal/smoke`;
const authorized = { 'x-myra-student-launch': capability };

test('authorized synthetic request works; capability is required and checked', async () => {
  const good = await fetch(smoke(), { headers: authorized });
  assert.equal(good.status, 200);
  assert.deepEqual(await good.json(), { status: 'ok', fixture: 'synthetic', studentRuntime: true });
  assert.equal((await fetch(smoke())).status, 401);
  assert.equal((await fetch(smoke(), { headers: { 'x-myra-student-launch': 'b'.repeat(64) } })).status, 401);
});

test('Host and Origin must match the exact student listener', async () => {
  assert.equal((await fetch(smoke(), { headers: { ...authorized, origin } })).status, 200);
  assert.equal((await fetch(smoke(), { headers: { ...authorized, origin: 'http://127.0.0.1:9999' } })).status, 403);
  assert.equal((await fetch(smoke(), { headers: { ...authorized, origin: 'null' } })).status, 403);
  const mismatchedHost = await new Promise<number>((resolve, reject) => {
    const request = httpRequest(smoke(), { headers: { ...authorized, host: 'localhost:9999' } }, (response) => {
      response.resume();
      resolve(response.statusCode ?? 0);
    });
    request.on('error', reject);
    request.end();
  });
  assert.equal(mismatchedHost, 403);
});

test('companion, provider, data, static and unknown paths are unavailable', async () => {
  for (const route of ['/api/tasks', '/api/memories', '/api/models', '/api/providers/gemini/key',
    '/api/config/apikey', '/api/education/chat', '/api/education/v1/catalog', '/user-characters/example',
    '/secrets.json', '/settings.json', '/assets/../secrets.json', '/unknown']) {
    const result = await fetch(`${origin}${route}`, { headers: authorized, redirect: 'manual' });
    assert.equal(result.status, 404, route);
  }
  assert.equal((await fetch(smoke(), { method: 'POST', headers: authorized })).status, 404);
  assert.equal((await fetch(`${origin}/api/providers/gemini/key`, { method: 'POST', headers: authorized })).status, 404);
});

test('WebSocket upgrade never reaches a handler', async () => {
  const port = Number(new URL(origin).port);
  const output = await new Promise<string>((resolve, reject) => {
    const socket = createConnection({ host: '127.0.0.1', port });
    let data = '';
    socket.setTimeout(1500, () => { socket.destroy(); reject(new Error('Upgrade did not close.')); });
    socket.on('connect', () => socket.write(`GET /live HTTP/1.1\r\nHost: 127.0.0.1:${port}\r\nConnection: Upgrade\r\nUpgrade: websocket\r\nSec-WebSocket-Version: 13\r\nSec-WebSocket-Key: ZGVtb25zdHJhdGlvbg==\r\nOrigin: ${origin}\r\n\r\n`));
    socket.on('data', (chunk) => { data += chunk; });
    socket.on('end', () => resolve(data));
    socket.on('close', () => resolve(data));
    socket.on('error', reject);
  });
  assert.doesNotMatch(output, /101 Switching Protocols/);
});
