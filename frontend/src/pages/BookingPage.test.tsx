import { screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { http, HttpResponse } from 'msw';
import { beforeEach, describe, expect, it } from 'vitest';
import { App } from '../App';
import { bookingId, eventDetails, eventId, pendingBooking } from '../test/fixtures';
import { renderWithProviders } from '../test/render';
import { server } from '../test/server';

// Checkout and confirmation also show which concert the booking is for.
beforeEach(() => server.use(http.get(`*/api/events/${eventId}`, () => HttpResponse.json(eventDetails))));

describe('BookingPage', () => {
  it('shows a declined payment, keeps the hold, and confirms on retry', async () => {
    server.use(
      http.get(`*/api/bookings/${bookingId}`, () => HttpResponse.json(pendingBooking())),
      http.post(`*/api/bookings/${bookingId}/pay`, async ({ request }) => {
        const { outcome } = (await request.json()) as { outcome: string };
        return outcome === 'FAILURE'
          ? HttpResponse.json(
              { error: { code: 'PAYMENT_FAILED', message: 'Payment was declined. Your tickets are still held.' } },
              { status: 402 },
            )
          : HttpResponse.json(pendingBooking({ status: 'CONFIRMED', confirmedAt: new Date().toISOString() }));
      }),
    );

    renderWithProviders(<App />, { route: `/bookings/${bookingId}` });

    expect(await screen.findByText(/Your tickets are held for/)).toHaveTextContent(/[45]:\d\d/);
    await userEvent.click(screen.getByRole('button', { name: 'Simulate declined payment' }));
    expect(await screen.findByRole('alert')).toHaveTextContent('Payment was declined');

    await userEvent.click(screen.getByRole('button', { name: 'Pay $230.00' }));
    expect(await screen.findByText("You're going!")).toBeInTheDocument();
    expect(screen.getByText('VIP-0001')).toBeInTheDocument();
    expect(screen.getByText('Total paid')).toBeInTheDocument();
  });

  it('counts down from the server, so a device clock set ahead does not end the hold early', async () => {
    // On a device 6 minutes ahead, expiresAt already looks past, but the server says 300 s are left.
    const booking = pendingBooking({ expiresAt: new Date(Date.now() - 60_000).toISOString(), secondsLeft: 300 });
    server.use(http.get(`*/api/bookings/${bookingId}`, () => HttpResponse.json(booking)));

    renderWithProviders(<App />, { route: `/bookings/${bookingId}` });

    expect(await screen.findByText(/Your tickets are held for/)).toHaveTextContent(/[45]:\d\d/);
    expect(screen.getByRole('button', { name: 'Pay $230.00' })).toBeEnabled();
  });

  it('shows that an expired hold released the tickets', async () => {
    server.use(http.get(`*/api/bookings/${bookingId}`, () => HttpResponse.json(pendingBooking({ status: 'EXPIRED' }))));

    renderWithProviders(<App />, { route: `/bookings/${bookingId}` });

    expect(await screen.findByRole('heading', { name: 'Your hold expired' })).toBeInTheDocument();
    expect(screen.getByRole('link', { name: 'Choose tickets again' })).toBeInTheDocument();
  });

  it("does not show another user's booking", async () => {
    server.use(
      http.get(`*/api/bookings/${bookingId}`, () =>
        HttpResponse.json({ error: { code: 'NOT_FOUND', message: 'Booking not found' } }, { status: 404 }),
      ),
    );

    renderWithProviders(<App />, { route: `/bookings/${bookingId}` });

    expect(await screen.findByRole('alert')).toHaveTextContent('Booking not found');
  });
});
