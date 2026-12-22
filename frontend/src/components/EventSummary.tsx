import { useQuery } from '@tanstack/react-query';
import { eventQuery } from '../api/queries';
import { EventImage } from './EventImage';
import { EventTime } from './EventTime';
import styles from './EventSummary.module.css';

/** Compact "which concert is this for" header used on checkout and confirmation. */
export function EventSummary({ eventId }: { eventId: string }) {
  // Only the event details are needed here, not live availability.
  const event = useQuery({ ...eventQuery(eventId), refetchInterval: false });
  if (!event.data) return null;

  return (
    <div className={styles.summary}>
      <EventImage src={event.data.imageUrl} className={styles.image} />
      <div>
        <p className={styles.name}>{event.data.name}</p>
        <p className={styles.muted}>
          {event.data.venue}, {event.data.city}
        </p>
        <p className={styles.muted}>
          <EventTime startsAt={event.data.startsAt} timezone={event.data.timezone} />
        </p>
      </div>
    </div>
  );
}
