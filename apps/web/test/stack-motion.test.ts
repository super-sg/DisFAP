import { expect, it } from 'vitest';
import { breakaway, unpack } from '../src/local/stack-motion.js';

it('opens all three purple layers before revealing the providers', () => {
  for (let i = 0; i < 12; i++) {
    expect(breakaway(0, i)).toBe(0);
    expect(breakaway(.24, i)).toBeGreaterThan(0);
    expect(breakaway(1, i)).toBe(1);
  }
  expect(unpack(.24, 0, false).release).toBe(0);
  expect(unpack(.4, 0, false).release).toBeGreaterThan(unpack(.4, 4, false).release);
});

it.each([true, false])('centers five separate logos in portrait=%s', portrait => {
  const positions = Array.from({ length: 5 }, (_, i) => unpack(1, i, portrait));
  expect(positions.reduce((sum, p) => sum + p.x, 0)).toBeCloseTo(0);
  expect(positions.reduce((sum, p) => sum + p.y, 0)).toBeCloseTo(0);
  positions.forEach(({ x, y, release }, i) => {
    expect(release).toBe(1);
    for (const other of positions.slice(i + 1)) {
      expect(Math.hypot(x - other.x, y - other.y)).toBeGreaterThan(1.7);
    }
  });
});

it.each([2, 3])('centers %i marks on both screen orientations', count => {
  for (const portrait of [true, false]) {
    const points = Array.from({ length: count }, (_, i) => unpack(1, i, portrait, count));
    expect(points.reduce((sum, p) => sum + p.x, 0)).toBeCloseTo(0);
    expect(points.reduce((sum, p) => sum + p.y, 0)).toBeCloseTo(0);
    expect(new Set(points.map(p => [p.x, p.y].join())).size).toBe(count);
  }
});
