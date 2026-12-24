import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { useEffect, useState } from 'react';
import { Link, useParams } from 'react-router';
import { ApiError } from '../api/client';
import { bookingQuery, cancelBooking, payBooking } from '../api/queries';
import type { Booking } from '../api/types';
import { Alert } from '../components/Alert';
import { Button } from '../components/Button';
import { OrderSummary } from '../components/OrderSummary';
import { EventSummary } from '../components/EventSummary';
import { ErrorState, Loading } from '../components/QueryStatus';
import { formatCountdown, formatDateTime, formatMoney } from '../lib/format';
import { TIER_NAMES } from '../lib/tiers';
import { useSecondsLeft } from '../lib/use-seconds-left';
import styles from './BookingPage.module.css';

export function BookingPage() {
  const { bookingId = '' } = useParams();
  const booking = useQuery(bookingQuery(bookingId));

  if (booking.isPending) return <Loading label="Loading your booking…" />;
  if (booking.isError) {
    const notFound = booking.error instanceof ApiError && booking.error.status === 404;
    return notFound ? (
      <ErrorState message="Booking not found. It may belong to another user." />
    ) : (
      <ErrorState message="Could not load your booking." onRetry={() => booking.refetch()} />
    );
  }

  switch (booking.data.status) {
    case 'PENDING_PAYMENT':
      return <Checkout booking={booking.data} receivedAt={booking.dataUpdatedAt} />;
    case 'CONFIRMED':
      return <Confirmation booking={booking.data} />;
    case 'EXPIRED':
      return (
        <Ended
          booking={booking.data}
          title="Your hold expired"
          text="The tickets went back on sale. You were not charged."
        />
      );
    case 'CANCELLED':
      return (
        <Ended
          booking={booking.data}
          title="Booking cancelled"
          text="The tickets went back on sale. Any payment was refunded."
        />
      );
  }
}

function Checkout({ booking, receivedAt }: { booking: Booking; receivedAt: number }) {
  const queryClient = useQueryClient();
  const secondsLeft = useSecondsLeft(booking.secondsLeft, receivedAt);
  const [error, setError] = useState<string>();

  const showBooking = (updated: Booking) => {
    queryClient.setQueryData(['bookings', booking.id], updated);
    // Availability changed for everyone.
    queryClient.invalidateQueries({ queryKey: ['events'] });
  };
  const refreshBooking = () => queryClient.invalidateQueries({ queryKey: ['bookings', booking.id] });

  const pay = useMutation({
    mutationFn: (outcome: 'SUCCESS' | 'FAILURE') => payBooking(booking.id, outcome),
    onMutate: () => setError(undefined),
    onSuccess: showBooking,
    onError: (err) => {
      if (err instanceof ApiError && (err.code === 'HOLD_EXPIRED' || err.code === 'INVALID_STATE')) {
        refreshBooking();
        return;
      }
      setError(
        err instanceof ApiError ? err.message : 'Network problem. Please try again, you will not be charged twice.',
      );
    },
  });

  const cancel = useMutation({
    mutationFn: () => cancelBooking(booking.id),
    onSuccess: showBooking,
    onError: refreshBooking,
  });

  // The server decides when the hold ends; at zero we ask it for the final status.
  const timeUp = secondsLeft === 0;
  useEffect(() => {
    if (timeUp) queryClient.invalidateQueries({ queryKey: ['bookings', booking.id] });
  }, [timeUp, queryClient, booking.id]);

  const busy = pay.isPending || cancel.isPending;

  return (
    <div className={styles.page}>
      <header>
        <h1>Complete your booking</h1>
        <p className={styles.muted}>Booking reference {shortId(booking.id)}</p>
      </header>

      <Alert tone={secondsLeft <= 60 ? 'warning' : 'info'}>
        Your tickets are held for <strong className={styles.timer}>{formatCountdown(secondsLeft)}</strong>. Pay before
        the timer ends to keep them.
      </Alert>

      <div className={styles.card}>
        <EventSummary eventId={booking.eventId} />
        <OrderSummary lines={booking.items} totalLabel="Total to pay" />
        <TicketList booking={booking} />
      </div>

      <div className={styles.card}>
        <h2>Payment</h2>
        <p className={styles.muted}>This is a simulated payment. Choose the result you want to test.</p>
        {error && <Alert tone="error">{error}</Alert>}
        <div className={styles.actions}>
          <Button
            onClick={() => pay.mutate('SUCCESS')}
            loading={pay.isPending && pay.variables === 'SUCCESS'}
            disabled={busy || secondsLeft === 0}
          >
            Pay {formatMoney(booking.totalCents)}
          </Button>
          <Button
            variant="secondary"
            onClick={() => pay.mutate('FAILURE')}
            loading={pay.isPending && pay.variables === 'FAILURE'}
            disabled={busy || secondsLeft === 0}
          >
            Simulate declined payment
          </Button>
          <Button variant="danger" onClick={() => cancel.mutate()} loading={cancel.isPending} disabled={busy}>
            Cancel booking
          </Button>
        </div>
      </div>
    </div>
  );
}

function Confirmation({ booking }: { booking: Booking }) {
  return (
    <div className={styles.page}>
      <Alert tone="success">
        <strong>You're going!</strong> Payment received. Booking reference {shortId(booking.id)}.
      </Alert>
      <div className={styles.card}>
        <EventSummary eventId={booking.eventId} />
        <OrderSummary lines={booking.items} totalLabel="Total paid" />
        <TicketList booking={booking} />
        {booking.confirmedAt && <p className={styles.muted}>Confirmed {formatDateTime(booking.confirmedAt)}</p>}
      </div>
      <Link to={`/events/${booking.eventId}`}>Book more tickets</Link>
    </div>
  );
}

function Ended({ booking, title, text }: { booking: Booking; title: string; text: string }) {
  return (
    <div className={styles.page}>
      <header>
        <h1>{title}</h1>
        <p className={styles.muted}>{text}</p>
      </header>
      <div className={styles.card}>
        <EventSummary eventId={booking.eventId} />
        <OrderSummary lines={booking.items} />
      </div>
      <Link to={`/events/${booking.eventId}`}>Choose tickets again</Link>
    </div>
  );
}

function TicketList({ booking }: { booking: Booking }) {
  if (booking.tickets.length === 0) return null;
  return (
    <div>
      <h2 className={styles.subTitle}>Your tickets</h2>
      <ul className={styles.tickets}>
        {booking.tickets.map((ticket) => (
          <li key={ticket.id}>
            <span>{TIER_NAMES[ticket.tier]}</span>
            <strong>{ticket.seatLabel ?? `Standing · #${ticket.id}`}</strong>
          </li>
        ))}
      </ul>
    </div>
  );
}

const shortId = (id: string) => id.slice(0, 8).toUpperCase();
