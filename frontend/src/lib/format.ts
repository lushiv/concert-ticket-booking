// Prices are always shown in USD (assignment requirement), whatever the user's country.
const usd = new Intl.NumberFormat('en-US', { style: 'currency', currency: 'USD' });

export function formatMoney(cents: number): string {
  return usd.format(cents / 100);
}

export function formatCountdown(seconds: number): string {
  const minutes = Math.floor(seconds / 60);
  return `${minutes}:${String(seconds % 60).padStart(2, '0')}`;
}

/** Calendar-style parts in the venue's time zone, e.g. { month: 'DEC', day: '31', time: 'Thu · 9:00 PM' }. */
export function formatDateParts(iso: string, timeZone: string) {
  const parts = new Intl.DateTimeFormat('en-US', {
    month: 'short',
    day: 'numeric',
    weekday: 'short',
    hour: 'numeric',
    minute: '2-digit',
    timeZone,
  }).formatToParts(new Date(iso));
  const part = (type: Intl.DateTimeFormatPartTypes) => parts.find((p) => p.type === type)?.value ?? '';
  return {
    month: part('month').toUpperCase(),
    day: part('day'),
    time: `${part('weekday')} · ${part('hour')}:${part('minute')} ${part('dayPeriod')}`,
  };
}

// Always names the time zone, so users anywhere know which clock a time is in.
// Without `timeZone` it uses the user's own zone.
export function formatDateTime(iso: string, options: { timeZone?: string; locale?: string } = {}): string {
  return new Intl.DateTimeFormat(options.locale, {
    weekday: 'short',
    month: 'short',
    day: 'numeric',
    year: 'numeric',
    hour: 'numeric',
    minute: '2-digit',
    timeZoneName: 'short',
    timeZone: options.timeZone,
  }).format(new Date(iso));
}
