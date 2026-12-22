import { useQuery } from '@tanstack/react-query';
import { Link } from 'react-router';
import { eventsQuery } from '../api/queries';
import { EventTime } from '../components/EventTime';
import { ErrorState, Loading } from '../components/QueryStatus';
import styles from './EventsPage.module.css';

export function EventsPage() {
  const events = useQuery(eventsQuery());

  if (events.isPending) return <Loading label="Loading events…" />;
  if (events.isError) return <ErrorState message="Could not load events." onRetry={() => events.refetch()} />;

  return (
    <section>
      <h1 className={styles.title}>Upcoming concerts</h1>
      {events.data.length === 0 ? (
        <p className={styles.empty}>No concerts on sale right now.</p>
      ) : (
        <ul className={styles.list}>
          {events.data.map((event) => (
            <li key={event.id}>
              <Link to={`/events/${event.id}`} className={styles.card}>
                <h2>{event.name}</h2>
                <p>{event.venue}</p>
                <p>
                  <EventTime startsAt={event.startsAt} timezone={event.timezone} />
                </p>
              </Link>
            </li>
          ))}
        </ul>
      )}
    </section>
  );
}
