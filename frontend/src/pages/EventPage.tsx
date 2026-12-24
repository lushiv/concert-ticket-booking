import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { useRef, useState } from 'react';
import { Link, useNavigate, useParams } from 'react-router';
import { ApiError } from '../api/client';
import { createBooking, eventQuery } from '../api/queries';
import type { BookingItem, Tier, TierCode } from '../api/types';
import { Alert } from '../components/Alert';
import { AvailableTickets, type Seat } from '../components/AvailableTickets';
import { Button } from '../components/Button';
import { OrderSummary } from '../components/OrderSummary';
import { QuantityStepper } from '../components/QuantityStepper';
import { EventImage } from '../components/EventImage';
import { EventTime } from '../components/EventTime';
import { ErrorState, Loading } from '../components/QueryStatus';
import { formatMoney } from '../lib/format';
import { TIER_DESCRIPTIONS, TIER_NAMES } from '../lib/tiers';
import styles from './EventPage.module.css';

type Quantities = Partial<Record<TierCode, number>>;
type ChosenSeats = Partial<Record<TierCode, Seat[]>>;

const LOW_STOCK = 10;

export function EventPage() {
  const { eventId = '' } = useParams();
  const navigate = useNavigate();
  const queryClient = useQueryClient();
  const event = useQuery(eventQuery(eventId));
  const [quantities, setQuantities] = useState<Quantities>({});
  const [seats, setSeats] = useState<ChosenSeats>({});
  const [notice, setNotice] = useState<{ tone: 'error' | 'warning'; text: string }>();

  // One Idempotency-Key per booking attempt. It is kept after a network failure, so retrying
  // the same attempt can never create two bookings, and dropped once the server has answered.
  const attemptKey = useRef<string | undefined>(undefined);

  const reserve = useMutation({
    mutationFn: (items: BookingItem[]) => {
      attemptKey.current ??= crypto.randomUUID();
      return createBooking({ eventId, items, idempotencyKey: attemptKey.current });
    },
    onSuccess: (booking) => {
      attemptKey.current = undefined;
      queryClient.setQueryData(['bookings', booking.id], booking);
      navigate(`/bookings/${booking.id}`);
    },
    onError: (error) => {
      // No answer, or a 5xx such as a gateway timeout: the booking may exist on the server, so the
      // key is kept and a retry returns that booking. A 4xx is a final answer, so the key is dropped.
      if (!(error instanceof ApiError) || error.status >= 500) {
        setNotice({ tone: 'error', text: 'Something went wrong. Please try again, you will not be booked twice.' });
        return;
      }
      attemptKey.current = undefined;
      if (error.code === 'INSUFFICIENT_INVENTORY') {
        const tier = error.details?.tier as TierCode;
        const available = Number(error.details?.available ?? 0);
        setQuantities((current) => ({ ...current, [tier]: available }));
        setNotice({
          tone: 'warning',
          text:
            available === 0
              ? `Sorry, ${TIER_NAMES[tier]} just sold out. Nothing was reserved.`
              : `Only ${available} ${TIER_NAMES[tier]} tickets are left, so we lowered your selection. Nothing was reserved yet.`,
        });
        // Refresh counts and the ticket list together.
        queryClient.invalidateQueries({ queryKey: ['events', eventId] });
        return;
      }
      if (error.code === 'SEAT_UNAVAILABLE') {
        const tier = error.details?.tier as TierCode;
        const taken = new Set(error.details?.ticketIds as string[]);
        const labels = (seats[tier] ?? []).filter((seat) => taken.has(seat.id)).map((seat) => seat.label);
        setSeats((current) => ({ ...current, [tier]: current[tier]?.filter((seat) => !taken.has(seat.id)) }));
        setNotice({
          tone: 'warning',
          text: `Sorry, ${labels.join(', ')} ${labels.length === 1 ? 'was' : 'were'} just taken by someone else. Please pick another seat. Nothing was reserved.`,
        });
        queryClient.invalidateQueries({ queryKey: ['events', eventId] });
        return;
      }
      setNotice({ tone: 'error', text: error.message });
    },
  });

  if (event.isPending) return <Loading label="Loading tickets…" />;
  if (event.isError) {
    const notFound = event.error instanceof ApiError && event.error.status === 404;
    return notFound ? (
      <ErrorState message="This event does not exist." />
    ) : (
      <ErrorState message="Could not load tickets." onRetry={() => event.refetch()} />
    );
  }

  const { tiers, maxTicketsPerTier } = event.data;
  const maxFor = (tier: Tier) => Math.min(tier.availableQuantity, maxTicketsPerTier);
  // Chosen seats win over the stepper for that tier. Availability refreshes in the background,
  // so a best-available quantity never goes above what is shown as available.
  const selected = tiers
    .map((tier) => {
      const chosen = seats[tier.code] ?? [];
      return chosen.length > 0
        ? { tier: tier.code, quantity: chosen.length, unitPriceCents: tier.priceCents, seats: chosen }
        : {
            tier: tier.code,
            quantity: Math.min(quantities[tier.code] ?? 0, maxFor(tier)),
            unitPriceCents: tier.priceCents,
          };
    })
    .filter((line) => line.quantity > 0);

  function startOver() {
    attemptKey.current = undefined;
    setNotice(undefined);
  }

  function changeQuantity(tier: TierCode, quantity: number) {
    startOver();
    setQuantities((current) => ({ ...current, [tier]: quantity }));
  }

  function toggleSeat(tier: TierCode, seat: Seat) {
    startOver();
    setSeats((current) => {
      const chosen = current[tier] ?? [];
      const next = chosen.some((s) => s.id === seat.id) ? chosen.filter((s) => s.id !== seat.id) : [...chosen, seat];
      return { ...current, [tier]: next.sort((a, b) => Number(a.id) - Number(b.id)) };
    });
  }

  function clearSeats(tier: TierCode) {
    startOver();
    setSeats((current) => ({ ...current, [tier]: [] }));
  }

  return (
    <div className={styles.page}>
      <Link to="/" className={styles.back}>
        ← All concerts
      </Link>
      <header className={styles.header}>
        <EventImage src={event.data.imageUrl} className={styles.hero} />
        <h1>{event.data.name}</h1>
        <p className={styles.where}>
          {event.data.venue}, {event.data.city}
        </p>
        <p>
          <EventTime startsAt={event.data.startsAt} timezone={event.data.timezone} />
        </p>
        {event.data.description && <p className={styles.description}>{event.data.description}</p>}
      </header>

      <div className={styles.layout}>
        <section aria-labelledby="tiers-heading">
          <h2 id="tiers-heading" className={styles.sectionTitle}>
            Choose tickets
          </h2>
          <ul className={styles.tiers}>
            {tiers.map((tier) => {
              const soldOut = tier.availableQuantity === 0;
              return (
                <li key={tier.code} className={`${styles.tier} ${soldOut ? styles.soldOut : ''}`}>
                  <div className={styles.tierInfo}>
                    <h3>{tier.name}</h3>
                    <p className={styles.muted}>{TIER_DESCRIPTIONS[tier.code]}</p>
                    <p className={styles.price}>{formatMoney(tier.priceCents)}</p>
                  </div>
                  <div className={styles.tierActions}>
                    {soldOut ? (
                      <span className={`${styles.badge} ${styles.badgeSoldOut}`}>Sold out</span>
                    ) : (
                      <span className={`${styles.badge} ${tier.availableQuantity <= LOW_STOCK ? styles.badgeLow : ''}`}>
                        {tier.availableQuantity <= LOW_STOCK
                          ? `Only ${tier.availableQuantity} left`
                          : `${tier.availableQuantity} left`}
                      </span>
                    )}
                    {seats[tier.code]?.length ? (
                      <p className={styles.chosen}>
                        {seats[tier.code]!.length} {seats[tier.code]!.length === 1 ? 'seat' : 'seats'} chosen
                        <button type="button" className={styles.link} onClick={() => clearSeats(tier.code)}>
                          Clear
                        </button>
                      </p>
                    ) : (
                      <QuantityStepper
                        label={tier.name}
                        value={Math.min(quantities[tier.code] ?? 0, maxFor(tier))}
                        max={maxFor(tier)}
                        onChange={(quantity) => changeQuantity(tier.code, quantity)}
                      />
                    )}
                  </div>
                </li>
              );
            })}
          </ul>
          <p className={styles.muted}>Up to {maxTicketsPerTier} tickets per tier in one booking.</p>
        </section>

        <aside className={styles.summary} aria-labelledby="summary-heading">
          <h2 id="summary-heading" className={styles.sectionTitle}>
            Your order
          </h2>
          {selected.length === 0 ? (
            <p className={styles.muted}>Select tickets to see your total.</p>
          ) : (
            <OrderSummary lines={selected.map((line) => ({ ...line, seats: line.seats?.map((seat) => seat.label) }))} />
          )}
          {notice && <Alert tone={notice.tone}>{notice.text}</Alert>}
          <Button
            onClick={() =>
              reserve.mutate(
                selected.map(({ tier, quantity, seats }) =>
                  seats ? { tier, ticketIds: seats.map((seat) => seat.id) } : { tier, quantity },
                ),
              )
            }
            disabled={selected.length === 0}
            loading={reserve.isPending}
          >
            Reserve tickets
          </Button>
          <p className={styles.muted}>Tickets are held for a few minutes while you pay.</p>
        </aside>
      </div>

      <AvailableTickets
        eventId={eventId}
        tiers={tiers}
        chosen={seats}
        maxPerTier={maxTicketsPerTier}
        onToggle={toggleSeat}
      />
    </div>
  );
}
