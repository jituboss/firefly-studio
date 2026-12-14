import { describe, expect, it } from 'vitest';
import { tidySchedule } from '@/lib/schedule-text';

describe('tidySchedule', () => {
  it.each([
    [1, '1st'],
    [2, '2nd'],
    [3, '3rd'],
    [4, '4th'],
    [11, '11th'],
    [13, '13th'],
    [22, '22nd'],
    [31, '31st'],
  ])('resolves day %i', (day, expected) => {
    expect(tidySchedule(`Every month on the ${day}(st/nd/rd/th) day`)).toBe(
      `Every month on the ${expected} day`,
    );
  });

  it('leaves other sentences alone', () => {
    expect(tidySchedule('Every week on Monday')).toBe('Every week on Monday');
  });
});
