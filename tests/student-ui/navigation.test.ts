import assert from 'node:assert/strict';
import { test } from 'node:test';
import { destinations, initialDestination, isAvailable, parentDestination, selectDestination } from '../../src/student/navigation';

test('Home opens the Subjects preview and Back returns Home', () => {
  assert.equal(initialDestination, 'Home');
  assert.equal(selectDestination(initialDestination, 'Subjects'), 'Subjects');
  assert.equal(selectDestination('Subjects', 'Subjects'), 'Subjects');
  assert.equal(selectDestination('Subjects', parentDestination()), 'Home');
});

test('unknown and future destinations preserve the current page', () => {
  for (const page of ['Home', 'Subjects'] as const) {
    for (const destination of [...destinations.slice(2), 'unknown']) {
      assert.equal(isAvailable(destination), false);
      assert.equal(selectDestination(page, destination), page);
    }
  }
});
