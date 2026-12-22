import { useEffect, useState } from 'react';

/** Seconds until `isoTime`, updated every second. Display only: the server enforces the real expiry. */
export function useSecondsLeft(isoTime: string): number {
  const [now, setNow] = useState(Date.now);

  useEffect(() => {
    const timer = setInterval(() => setNow(Date.now()), 1_000);
    return () => clearInterval(timer);
  }, []);

  return Math.max(0, Math.ceil((Date.parse(isoTime) - now) / 1_000));
}
