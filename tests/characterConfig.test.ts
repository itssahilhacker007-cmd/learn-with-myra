import assert from 'node:assert/strict';
import test from 'node:test';
import { resolveCharacter, NO_CHARACTER, CHARACTERS } from '../src/character/config/registry';
import { configFromProfile } from '../src/character/config/fromProfile';
import type { CharacterProfile } from '../shared/character/profile';

const profile = {
  id: 'synthetic', displayName: 'Synthetic fixture', model: { file: 'model.pmx', textureMap: 'textures.json' },
  scale: 1, groundOffset: 0, skeleton: { humanoid: { SPINE: { bone: 'spine' } } },
  morphs: { map: {} }, materials: { roles: {} },
} as unknown as CharacterProfile;

test('profile supplies model data and owns independent rendering defaults', () => {
  const a = configFromProfile(profile), b = configFromProfile(profile);
  assert.equal(a.bones.upperBody, 'spine');
  assert.equal(a.camera.targetBone, 'spine');
  assert.equal(a.modelUrl, '/user-characters/synthetic/model.pmx');
  a.lighting.keyIntensity = 99;
  assert.notEqual(b.lighting.keyIntensity, 99);
});

test('registry resolves empty, imported, unavailable and built-in selections', async () => {
  const original = globalThis.fetch;
  let installed = false;
  const requests: string[] = [];
  globalThis.fetch = async (url) => {
    const path = String(url); requests.push(path);
    if (path === '/api/characters') return Response.json(installed ? [profile] : []);
    return path.endsWith('/synthetic') ? Response.json(profile) : new Response('', { status: 404 });
  };
  try {
    await assert.rejects(resolveCharacter(undefined), { message: NO_CHARACTER });
    await assert.rejects(resolveCharacter('removed'), { message: NO_CHARACTER });
    installed = true;
    assert.equal((await resolveCharacter(undefined)).config.id, 'synthetic');
    assert.equal((await resolveCharacter('removed')).config.id, 'synthetic');
    CHARACTERS.synthetic = configFromProfile(profile);
    const before = requests.length;
    assert.equal((await resolveCharacter('synthetic')).config.id, 'synthetic');
    assert.equal(requests.length, before);
    assert.ok(requests.every(path => path.startsWith('/api/characters')));
  } finally {
    delete CHARACTERS.synthetic;
    globalThis.fetch = original;
  }
});

test('network failure does not switch characters', async () => {
  const original = globalThis.fetch;
  const requests: string[] = [];
  globalThis.fetch = async (url) => {
    requests.push(String(url));
    throw new TypeError('Network unavailable');
  };
  try {
    await assert.rejects(resolveCharacter('selected'), { message: 'Network unavailable' });
    assert.deepEqual(requests, ['/api/characters/selected']);
  } finally {
    globalThis.fetch = original;
  }
});

test('HTTP 500 does not switch characters and retains status', async () => {
  const original = globalThis.fetch;
  const requests: string[] = [];
  globalThis.fetch = async (url) => {
    requests.push(String(url));
    return new Response('', { status: 500 });
  };
  try {
    await assert.rejects(resolveCharacter('selected'), (error: Error & { status?: number }) => error.status === 500);
    assert.deepEqual(requests, ['/api/characters/selected']);
  } finally {
    globalThis.fetch = original;
  }
});

test('invalid profile does not switch characters', async () => {
  const original = globalThis.fetch;
  const requests: string[] = [];
  globalThis.fetch = async (url) => {
    requests.push(String(url));
    return Response.json({ id: 'selected' });
  };
  try {
    await assert.rejects(resolveCharacter('selected'));
    assert.deepEqual(requests, ['/api/characters/selected']);
  } finally {
    globalThis.fetch = original;
  }
});

test('malformed profile response does not switch characters', async () => {
  const original = globalThis.fetch;
  const requests: string[] = [];
  globalThis.fetch = async (url) => {
    requests.push(String(url));
    return new Response('{', { headers: { 'Content-Type': 'application/json' } });
  };
  try {
    await assert.rejects(resolveCharacter('selected'), SyntaxError);
    assert.deepEqual(requests, ['/api/characters/selected']);
  } finally {
    globalThis.fetch = original;
  }
});

test('listing failures do not become a confirmed empty installation', async () => {
  const original = globalThis.fetch;
  for (const failure of [
    () => { throw new TypeError('Network unavailable'); },
    () => new Response('', { status: 500 }),
    () => new Response('{', { headers: { 'Content-Type': 'application/json' } }),
  ]) {
    globalThis.fetch = async (url) => String(url) === '/api/characters/removed' ? new Response('', { status: 404 }) : failure();
    try {
      await assert.rejects(resolveCharacter(undefined), (error: Error) => error.message !== NO_CHARACTER);
      await assert.rejects(resolveCharacter('removed'), (error: Error) => error.message !== NO_CHARACTER);
    } finally {
      globalThis.fetch = original;
    }
  }
});
