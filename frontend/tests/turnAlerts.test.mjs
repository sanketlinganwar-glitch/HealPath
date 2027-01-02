import test from 'node:test';
import assert from 'node:assert/strict';
import { evaluateTurnAlert } from '../src/utils/turnAlerts.js';

test('fires approaching alert when peopleAhead <= threshold and deduplicates', () => {
  const sent = new Set();
  const none = evaluateTurnAlert({ tokenId: 10, tokenNumber: 'C-014', status: 'waiting', peopleAhead: 4, threshold: 2, sentKeys: sent });
  assert.equal(none, null);

  const soon = evaluateTurnAlert({ tokenId: 10, tokenNumber: 'C-014', status: 'waiting', peopleAhead: 2, estWaitMin: 14, room: 'Room 201', threshold: 2, sentKeys: sent });
  assert.ok(soon);
  assert.equal(soon.type, 'approaching');
  assert.ok(soon.title.includes('2 patient(s) ahead'));

  sent.add(soon.key);
  const dup = evaluateTurnAlert({ tokenId: 10, tokenNumber: 'C-014', status: 'waiting', peopleAhead: 2, threshold: 2, sentKeys: sent });
  assert.equal(dup, null);
});

test('fires localized HI/MR called alert and stays silent on completed tokens', () => {
  const hi = evaluateTurnAlert({ tokenId: 11, tokenNumber: 'G-002', status: 'in_progress', room: 'Room 101', lang: 'hi' });
  assert.ok(hi.title.includes('G-002'));
  assert.equal(hi.type, 'now_called');

  const mr = evaluateTurnAlert({ tokenId: 12, tokenNumber: 'O-005', status: 'waiting', peopleAhead: 1, threshold: 2, lang: 'mr' });
  assert.ok(mr.title.includes('1 रुग्ण'));

  const done = evaluateTurnAlert({ tokenId: 13, tokenNumber: 'C-001', status: 'completed', peopleAhead: 0, threshold: 2 });
  assert.equal(done, null);
});
