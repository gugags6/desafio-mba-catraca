import { describe, expect, it } from 'vitest';
import { computeAvailableSeats } from '../../../src/modules/events/index.ts';

describe('F02 computeAvailableSeats (R05, fonte única)', () => {
  it.each([
    [10, 0, 'published', 10],
    [10, 3, 'published', 7],
    [10, 10, 'published', 0],
    [10, 12, 'published', 0], // nunca negativo
    [10, 3, 'draft', 7],
    [10, 0, 'cancelled', 0],
    [10, 3, 'cancelled', 0],
  ] as const)('F02-AC11 capacity=%i occupied=%i status=%s → %i', (capacity, occupied, status, expected) => {
    expect(computeAvailableSeats(capacity, occupied, status)).toBe(expected);
  });
});
