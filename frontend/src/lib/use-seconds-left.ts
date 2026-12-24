import { useEffect, useState } from 'react';

/**
 * Counts down from the server's `secondsLeft`. The device clock is only used to measure how much time
 * has passed since the booking was received, so a device clock that is set wrong does not matter.
 * Display only: the server enforces the real expiry.
 */
export function useSecondsLeft(secondsLeft: number, receivedAt: number): number {
  const [now, setNow] = useState(Date.now);

  useEffect(() => {
    const timer = setInterval(() => setNow(Date.now()), 1_000);
    return () => clearInterval(timer);
  }, []);

  return Math.max(0, Math.ceil(secondsLeft - (now - receivedAt) / 1_000));
}
