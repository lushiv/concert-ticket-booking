import { screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { http, HttpResponse } from 'msw';
import { describe, expect, it } from 'vitest';
import { App } from '../App';
import { bookingId, eventDetails, eventId, pendingBooking } from '../test/fixtures';
import { renderWithProviders } from '../test/render';
import { server } from '../test/server';

const vipSeats = ['41', '42', '43'].map((id) => ({ id, tier: 'VIP', seatLabel: `VIP-00${id}`, priceCents: 10_000 }));

function mockEvent(details = eventDetails) {
  server.use(
    http.get(`*/api/events/${eventId}`, () => HttpResponse.json(details)),
    http.get(`*/api/events/${eventId}/tickets`, ({ request }) =>
      HttpResponse.json({
        tickets: new URL(request.url).searchParams.get('tier') === 'VIP' ? vipSeats : [],
        nextCursor: null,
      }),
    ),
  );
}

describe('EventPage', () => {
  it('shows each tier with price, availability, and sold-out state', async () => {
    mockEvent();

    renderWithProviders(<App />, { route: `/events/${eventId}` });

    const vip = (await screen.findByRole('heading', { name: 'VIP' })).closest('li')!;
    expect(within(vip).getByText('$100.00')).toBeInTheDocument();
    expect(within(vip).getByText('Only 3 left')).toBeInTheDocument();

    const frontRow = screen.getByRole('heading', { name: 'Front Row' }).closest('li')!;
    expect(within(frontRow).getByText('Sold out')).toBeInTheDocument();
    expect(within(frontRow).getByRole('button', { name: 'Add one Front Row ticket' })).toBeDisabled();
  });

  it('never lets the user pick more than are available', async () => {
    mockEvent();
    renderWithProviders(<App />, { route: `/events/${eventId}` });

    const add = await screen.findByRole('button', { name: 'Add one VIP ticket' });
    for (let i = 0; i < 5; i++) await userEvent.click(add);

    expect(screen.getByRole('group', { name: 'VIP quantity' })).toHaveTextContent('3');
    expect(add).toBeDisabled();
  });

  it('reserves the selected tickets and opens checkout', async () => {
    mockEvent();
    let request: { body: unknown; user: string | null; key: string | null } | undefined;
    server.use(
      http.post('*/api/bookings', async ({ request: req }) => {
        request = {
          body: await req.json(),
          user: req.headers.get('x-user-id'),
          key: req.headers.get('idempotency-key'),
        };
        return HttpResponse.json(pendingBooking(), { status: 201 });
      }),
      http.get(`*/api/bookings/${bookingId}`, () => HttpResponse.json(pendingBooking())),
    );
    sessionStorage.setItem('currentUser', 'kenji.tanaka');

    renderWithProviders(<App />, { route: `/events/${eventId}` });
    await userEvent.click(await screen.findByRole('button', { name: 'Add one VIP ticket' }));
    await userEvent.click(screen.getByRole('button', { name: 'Add one General Admission ticket' }));
    expect(screen.getByRole('complementary')).toHaveTextContent('$110.00');
    await userEvent.click(screen.getByRole('button', { name: 'Reserve tickets' }));

    expect(await screen.findByRole('heading', { name: 'Complete your booking' })).toBeInTheDocument();
    expect(request?.body).toEqual({
      eventId,
      items: [
        { tier: 'VIP', quantity: 1 },
        { tier: 'GA', quantity: 1 },
      ],
    });
    expect(request?.user).toBe('kenji.tanaka');
    expect(request?.key).toMatch(/^[0-9a-f-]{36}$/);
  });

  it('retries with the same Idempotency-Key after a gateway timeout, so no second booking is made', async () => {
    mockEvent();
    const keys: (string | null)[] = [];
    server.use(
      http.post('*/api/bookings', ({ request }) => {
        keys.push(request.headers.get('idempotency-key'));
        // The first attempt may have been booked on the server, but the browser only sees a 504.
        return keys.length === 1
          ? new HttpResponse(null, { status: 504 })
          : HttpResponse.json(pendingBooking(), { status: 201 });
      }),
      http.get(`*/api/bookings/${bookingId}`, () => HttpResponse.json(pendingBooking())),
    );

    renderWithProviders(<App />, { route: `/events/${eventId}` });
    await userEvent.click(await screen.findByRole('button', { name: 'Add one VIP ticket' }));
    await userEvent.click(screen.getByRole('button', { name: 'Reserve tickets' }));
    expect(await screen.findByRole('alert')).toHaveTextContent('you will not be booked twice');
    await userEvent.click(screen.getByRole('button', { name: 'Reserve tickets' }));

    expect(await screen.findByRole('heading', { name: 'Complete your booking' })).toBeInTheDocument();
    expect(keys).toHaveLength(2);
    expect(keys[1]).toBe(keys[0]);
  });

  it('explains and adjusts the selection when someone else bought the tickets first', async () => {
    mockEvent();
    server.use(
      http.post('*/api/bookings', () =>
        HttpResponse.json(
          {
            error: {
              code: 'INSUFFICIENT_INVENTORY',
              message: 'Only 1 VIP tickets available',
              details: { tier: 'VIP', available: 1 },
            },
          },
          { status: 409 },
        ),
      ),
    );

    renderWithProviders(<App />, { route: `/events/${eventId}` });
    const add = await screen.findByRole('button', { name: 'Add one VIP ticket' });
    await userEvent.click(add);
    await userEvent.click(add);
    await userEvent.click(screen.getByRole('button', { name: 'Reserve tickets' }));

    expect(await screen.findByText(/Only 1 VIP tickets are left/)).toBeInTheDocument();
    expect(screen.getByRole('group', { name: 'VIP quantity' })).toHaveTextContent('1');
  });

  it('books the seats the user picked', async () => {
    mockEvent();
    let body: unknown;
    server.use(
      http.post('*/api/bookings', async ({ request }) => {
        body = await request.json();
        return HttpResponse.json(pendingBooking(), { status: 201 });
      }),
      http.get(`*/api/bookings/${bookingId}`, () => HttpResponse.json(pendingBooking())),
    );

    renderWithProviders(<App />, { route: `/events/${eventId}` });
    await userEvent.click(await screen.findByRole('button', { name: 'VIP-0043' }));
    await userEvent.click(screen.getByRole('button', { name: 'VIP-0041' }));

    expect(screen.getByRole('button', { name: 'VIP-0041' })).toHaveAttribute('aria-pressed', 'true');
    const vip = screen.getByRole('heading', { name: 'VIP' }).closest('li')!;
    expect(within(vip).getByText(/2 seats chosen/)).toBeInTheDocument();
    expect(screen.getByRole('complementary')).toHaveTextContent('VIP-0041, VIP-0043');
    expect(screen.getByRole('complementary')).toHaveTextContent('$200.00');

    await userEvent.click(screen.getByRole('button', { name: 'Reserve tickets' }));
    expect(await screen.findByRole('heading', { name: 'Complete your booking' })).toBeInTheDocument();
    expect(body).toEqual({ eventId, items: [{ tier: 'VIP', ticketIds: ['41', '43'] }] });
  });

  it('explains which seat someone else took and drops it from the selection', async () => {
    mockEvent();
    server.use(
      http.post('*/api/bookings', () =>
        HttpResponse.json(
          {
            error: {
              code: 'SEAT_UNAVAILABLE',
              message: 'Some chosen VIP seats are no longer available',
              details: { tier: 'VIP', ticketIds: ['41'] },
            },
          },
          { status: 409 },
        ),
      ),
    );

    renderWithProviders(<App />, { route: `/events/${eventId}` });
    await userEvent.click(await screen.findByRole('button', { name: 'VIP-0041' }));
    await userEvent.click(screen.getByRole('button', { name: 'VIP-0042' }));
    await userEvent.click(screen.getByRole('button', { name: 'Reserve tickets' }));

    expect(await screen.findByText(/VIP-0041 was just taken by someone else/)).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'VIP-0041' })).toHaveAttribute('aria-pressed', 'false');
    expect(screen.getByText(/1 seat chosen/)).toBeInTheDocument();
  });

  it('clearing chosen seats brings back the quantity picker', async () => {
    mockEvent();
    renderWithProviders(<App />, { route: `/events/${eventId}` });

    await userEvent.click(await screen.findByRole('button', { name: 'VIP-0042' }));
    await userEvent.click(screen.getByRole('button', { name: 'Clear' }));

    expect(screen.getByRole('group', { name: 'VIP quantity' })).toBeInTheDocument();
    expect(screen.getByText('Select tickets to see your total.')).toBeInTheDocument();
  });
});
