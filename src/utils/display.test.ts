import test from 'node:test';
import assert from 'node:assert/strict';
import { clampBoundsToWorkArea, computeDisplayProfile } from './display';

test('adapts profile accurately across Compact, HD, Full HD, 2K, and 4K monitors', () => {
  assert.equal(computeDisplayProfile(390, 844, 390, 844, 2).tier, 'compact');
  assert.equal(computeDisplayProfile(1280, 720, 1366, 768, 1).tier, 'hd');
  assert.equal(computeDisplayProfile(1440, 900, 1920, 1080, 1).tier, 'fhd');
  assert.equal(computeDisplayProfile(2200, 1200, 2560, 1440, 1).tier, 'qhd');
  assert.equal(computeDisplayProfile(3000, 1600, 3840, 2160, 1.5).tier, 'uhd');
  assert.equal(computeDisplayProfile(1440, 900, 1920, 1080, 1.25).scalingPercent, 125);
});

test('clamps off-screen window bounds strictly inside visible monitor work area', () => {
  const workArea = { x: 0, y: 0, width: 1920, height: 1040 };
  const clamped = clampBoundsToWorkArea(
    { x: 1800, y: -200, width: 2200, height: 900 },
    workArea,
    860,
    560
  );
  assert.equal(clamped.width, 1920);
  assert.equal(clamped.height, 900);
  assert.equal(clamped.x, 0);
  assert.equal(clamped.y, 0);
});

test('preserves ultra-small resizable window bounds down to 200x140', () => {
  const workArea = { x: 0, y: 0, width: 1920, height: 1040 };
  const clamped = clampBoundsToWorkArea({ x: 100, y: 100, width: 200, height: 140 }, workArea);
  assert.equal(clamped.width, 200);
  assert.equal(clamped.height, 140);
  assert.equal(computeDisplayProfile(200, 140, 1920, 1080, 1).tier, 'compact');
});
