import { useInfiniteQuery } from '@tanstack/react-query';
import { useState } from 'react';
import { availableTicketsQuery } from '../api/queries';
import type { Tier, TierCode } from '../api/types';
import { Button } from './Button';
import styles from './AvailableTickets.module.css';

export type Seat = { id: string; label: string };

type Props = {
  eventId: string;
  tiers: Tier[];
  chosen: Partial<Record<TierCode, Seat[]>>;
  maxPerTier: number;
  onToggle: (tier: TierCode, seat: Seat) => void;
};

export function AvailableTickets({ eventId, tiers, chosen, maxPerTier, onToggle }: Props) {
  const [tier, setTier] = useState<TierCode>(tiers[0]?.code ?? 'VIP');
  const tickets = useInfiniteQuery(availableTicketsQuery(eventId, tier));
  const list = tickets.data?.pages.flatMap((page) => page.tickets) ?? [];
  const chosenIds = new Set(chosen[tier]?.map((seat) => seat.id));
  const atLimit = chosenIds.size >= maxPerTier;

  return (
    <section className={styles.panel} aria-labelledby="available-heading">
      <h2 id="available-heading">All available tickets</h2>
      <p className={styles.muted}>
        Click VIP or Front Row seats to choose them, or use + above and we pick the best available. General Admission is
        standing, so just choose how many.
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
        {list.map((ticket) => {
          if (!ticket.seatLabel) return <li key={ticket.id}>GA #{ticket.id}</li>;
          const seat = { id: ticket.id, label: ticket.seatLabel };
          const isChosen = chosenIds.has(seat.id);
          return (
            <li key={ticket.id}>
              <button
                type="button"
                className={styles.seat}
                aria-pressed={isChosen}
                disabled={!isChosen && atLimit}
                onClick={() => onToggle(tier, seat)}
              >
                {seat.label}
              </button>
            </li>
          );
        })}
      </ul>

      {tickets.hasNextPage && (
        <Button variant="secondary" onClick={() => tickets.fetchNextPage()} loading={tickets.isFetchingNextPage}>
          Show more
        </Button>
      )}
    </section>
  );
}
