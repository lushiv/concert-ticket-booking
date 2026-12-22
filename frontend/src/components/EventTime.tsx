import { formatDateTime } from '../lib/format';
import styles from './EventTime.module.css';

/** Venue local time first (when the concert really starts), then the user's own time if their zone differs. */
export function EventTime({ startsAt, timezone }: { startsAt: string; timezone: string }) {
  const userTimeZone = Intl.DateTimeFormat().resolvedOptions().timeZone;

  return (
    <span>
      <time dateTime={startsAt}>{formatDateTime(startsAt, { timeZone: timezone })}</time>
      {userTimeZone !== timezone && <span className={styles.local}> · {formatDateTime(startsAt)} your time</span>}
    </span>
  );
}
