import { describe, expect, it } from 'vitest';
import { formatDateTime, formatMoney } from './format';

describe('formatMoney', () => {
  it.each([
    [10_000, '$100.00'],
    [23_000, '$230.00'],
    [1_050, '$10.50'],
    [0, '$0.00'],
  ])('formats %i cents as %s', (cents, expected) => {
    expect(formatMoney(cents)).toBe(expected);
  });
});

describe('formatDateTime', () => {
  it('includes the time zone so global users know which time is meant', () => {
    expect(formatDateTime('2027-07-15T19:30:00.000Z', 'en-US')).toMatch(/2027.*(UTC|GMT|[A-Z]{2,4}T)/);
  });
});
