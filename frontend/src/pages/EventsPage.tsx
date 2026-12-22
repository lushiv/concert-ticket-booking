import { useQuery } from '@tanstack/react-query';
import { useState } from 'react';
import { Link } from 'react-router';
import { eventsQuery } from '../api/queries';
import { EventImage } from '../components/EventImage';
import { ErrorState, Loading } from '../components/QueryStatus';
import { formatDateParts } from '../lib/format';
import styles from './EventsPage.module.css';

export function EventsPage() {
  const events = useQuery(eventsQuery());
  const [search, setSearch] = useState('');

  if (events.isPending) return <Loading label="Loading events…" />;
  if (events.isError) return <ErrorState message="Could not load events." onRetry={() => events.refetch()} />;

  const term = search.trim().toLowerCase();
  const matches = events.data.filter((event) =>
    [event.name, event.city, event.venue].some((text) => text.toLowerCase().includes(term)),
  );

  return (
    <section>
      <div className={styles.top}>
        <div>
          <h1 className={styles.title}>Upcoming concerts</h1>
          <p className={styles.muted}>
            {matches.length} {matches.length === 1 ? 'event' : 'events'} · times shown in each venue's local time
          </p>
        </div>
        <input
          type="search"
          className={styles.search}
          placeholder="Search by event, city or venue"
          aria-label="Search events"
          value={search}
          onChange={(event) => setSearch(event.target.value)}
        />
      </div>

      {matches.length === 0 ? (
        <p className={styles.muted}>{term ? `No events match "${search}".` : 'No concerts on sale right now.'}</p>
      ) : (
        <ul className={styles.list}>
          {matches.map((event) => {
            const date = formatDateParts(event.startsAt, event.timezone);
            return (
              <li key={event.id}>
                <Link to={`/events/${event.id}`} className={styles.card}>
                  <div className={styles.date} aria-hidden="true">
                    <span>{date.month}</span>
                    <strong>{date.day}</strong>
                  </div>
                  <EventImage src={event.imageUrl} className={styles.image} />
                  <div className={styles.info}>
                    <p className={styles.time}>{date.time}</p>
                    <h2>{event.name}</h2>
                    <p className={styles.muted}>
                      {event.city} · {event.venue}
                    </p>
                  </div>
                  <span className={styles.cta}>Find tickets</span>
                </Link>
              </li>
            );
          })}
        </ul>
      )}
    </section>
  );
}
