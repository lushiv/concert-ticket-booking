import { useInfiniteQuery } from '@tanstack/react-query';
import { useState } from 'react';
import { availableTicketsQuery } from '../api/queries';
import type { Tier, TierCode } from '../api/types';
import { Button } from './Button';
import styles from './AvailableTickets.module.css';

export function AvailableTickets({ eventId, tiers }: { eventId: string; tiers: Tier[] }) {
  const [tier, setTier] = useState<TierCode>(tiers[0]?.code ?? 'VIP');
  const tickets = useInfiniteQuery(availableTicketsQuery(eventId, tier));
  const list = tickets.data?.pages.flatMap((page) => page.tickets) ?? [];

  return (
    <section className={styles.panel} aria-labelledby="available-heading">
      <h2 id="available-heading">All available tickets</h2>
      <p className={styles.muted}>
        Tickets are assigned automatically when you reserve, starting from the best available.
      </p>

      <div className={styles.tabs} role="tablist" aria-label="Ticket tier">
        {tiers.map((option) => (
          <button
            key={option.code}
            type="button"
            role="tab"
            aria-selected={option.code === tier}
            className={option.code === tier ? styles.activeTab : undefined}
            onClick={() => setTier(option.code)}
          >
            {option.name} ({option.availableQuantity})
          </button>
        ))}
      </div>

      {tickets.isPending && <p className={styles.muted}>Loading…</p>}
      {tickets.isError && <p className={styles.error}>Could not load tickets.</p>}
      {tickets.isSuccess && list.length === 0 && <p className={styles.muted}>No tickets left in this tier.</p>}

      <ul className={styles.list} role="tabpanel">
        {list.map((ticket) => (
          <li key={ticket.id}>{ticket.seatLabel ?? `GA #${ticket.id}`}</li>
        ))}
      </ul>

      {tickets.hasNextPage && (
        <Button variant="secondary" onClick={() => tickets.fetchNextPage()} loading={tickets.isFetchingNextPage}>
          Show more
        </Button>
      )}
    </section>
  );
}
