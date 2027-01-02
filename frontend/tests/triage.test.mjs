import test from 'node:test';
import assert from 'node:assert/strict';
import { evaluateTriage, detectRedFlagKeywords } from '../src/utils/triageEngine.js';

test('triage triggers instant emergency for checked red-flags and EN/HI/MR/Hinglish keywords', () => {
  const checked = evaluateTriage({ checkedRedFlags: ['chest_pain'] });
  assert.equal(checked.isEmergency, true);
  assert.equal(checked.priority, 'emergency');

  for (const phrase of ['severe chest pain', 'chhati me dard', 'छातीत दुखणे', 'सीने में दर्द', 'saans nahi aa rahi', 'behosh ho gaya']) {
    const hits = detectRedFlagKeywords(phrase);
    assert.ok(hits.length > 0, `Expected red-flag detection for: ${phrase}`);
    const res = evaluateTriage({ freeText: phrase });
    assert.equal(res.isEmergency, true);
  }
});

test('triage routes child fever to Pediatrics and adult symptoms to correct specialty', () => {
  assert.equal(evaluateTriage({ ageGroup: 'child', selectedChipIds: ['fever'] }).departmentName, 'Pediatrics');
  assert.equal(evaluateTriage({ ageGroup: 'adult', selectedChipIds: ['joint_pain'] }).departmentName, 'Orthopedics');
  assert.equal(evaluateTriage({ ageGroup: 'adult', selectedChipIds: ['ear_pain'] }).departmentName, 'ENT');
  assert.equal(evaluateTriage({ ageGroup: 'adult', selectedChipIds: ['palpitations'], severity: 'mild' }).departmentName, 'Cardiology');
  assert.equal(evaluateTriage({ ageGroup: 'adult', freeText: 'ghutne dard since 3 days' }).departmentName, 'Orthopedics');
});

test('triage escalates severe cardiac chip to emergency alert', () => {
  const res = evaluateTriage({ ageGroup: 'senior', selectedChipIds: ['chest_check'], severity: 'severe' });
  assert.equal(res.isEmergency, true);
  assert.equal(res.priority, 'emergency');
});
