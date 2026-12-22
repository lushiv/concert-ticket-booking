import { screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { http, HttpResponse } from 'msw';
import { describe, expect, it } from 'vitest';
import { App } from '../App';
import { bookingId, eventDetails, eventId, pendingBooking } from '../test/fixtures';
import { renderWithProviders } from '../test/render';
import { server } from '../test/server';

function mockEvent(details = eventDetails) {
  server.use(
    http.get(`*/api/events/${eventId}`, () => HttpResponse.json(details)),
    http.get(`*/api/events/${eventId}/tickets`, () => HttpResponse.json({ tickets: [], nextCursor: null })),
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
    localStorage.setItem('currentUser', 'kenji.tanaka');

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
});
