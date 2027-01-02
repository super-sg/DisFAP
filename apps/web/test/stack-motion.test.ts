import { expect, it } from 'vitest';
import { unpack } from '../src/local/stack-motion.js';

it('lifts the lid before releasing the logo blocks', () => {
  expect(unpack(0, 0, false)).toMatchObject({ lift: 0, split: 0, release: 0 });
  expect(unpack(.15, 0, false).lift).toBeGreaterThan(0);
  expect(unpack(.15, 0, false)).toMatchObject({ split: 0, release: 0 });
  expect(unpack(.23, 0, false).breakaway).toBeGreaterThan(0);
  expect(unpack(.23, 0, false).release).toBe(0);
  expect(unpack(.4, 0, false).release).toBeGreaterThan(unpack(.4, 11, false).release);
});

it.each([true, false])('separates all twelve logos in portrait=%s', portrait => {
  const positions = Array.from({ length: 12 }, (_, i) => unpack(1, i, portrait));
  positions.forEach(({ x, y, release, breakaway }, i) => {
    expect(breakaway).toBe(1);
    expect(release).toBe(1);
    for (const other of positions.slice(i + 1)) {
      expect(Math.hypot(x - other.x, y - other.y)).toBeGreaterThan(1.4);
    }
  });
});
