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
  it('shows the venue time with its zone name', () => {
    expect(formatDateTime('2027-07-15T23:30:00.000Z', { timeZone: 'America/New_York', locale: 'en-US' })).toBe(
      'Thu, Jul 15, 2027, 7:30 PM EDT',
    );
  });

  it('shows the same moment in another zone', () => {
    expect(formatDateTime('2027-07-15T23:30:00.000Z', { timeZone: 'Asia/Kathmandu', locale: 'en-US' })).toBe(
      'Fri, Jul 16, 2027, 5:15 AM GMT+5:45',
    );
  });
});
