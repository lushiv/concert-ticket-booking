import { screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { http, HttpResponse } from 'msw';
import { describe, expect, it } from 'vitest';
import { renderWithProviders } from '../test/render';
import { server } from '../test/server';
import { EventsPage } from './EventsPage';

const event = {
  id: '9b2f6c1e-4a8d-4f3b-a1c7-3e5d8f0b2a64',
  name: 'Summer Lights Festival',
  venue: 'Madison Square Garden, New York',
  startsAt: '2027-07-15T19:30:00.000Z',
};

describe('EventsPage', () => {
  it('lists events with a link to each one', async () => {
    server.use(http.get('*/api/events', () => HttpResponse.json([event])));

    renderWithProviders(<EventsPage />);

    expect(screen.getByRole('status')).toHaveTextContent('Loading events');
    const link = await screen.findByRole('link', { name: /Summer Lights Festival/ });
    expect(link).toHaveAttribute('href', `/events/${event.id}`);
  });

  it('shows an error and recovers on retry', async () => {
    let calls = 0;
    server.use(
      http.get('*/api/events', () =>
        ++calls === 1
          ? HttpResponse.json({ error: { code: 'INTERNAL_ERROR' } }, { status: 500 })
          : HttpResponse.json([event]),
      ),
    );

    renderWithProviders(<EventsPage />);

    expect(await screen.findByRole('alert')).toHaveTextContent('Could not load events.');
    await userEvent.click(screen.getByRole('button', { name: 'Try again' }));
    expect(await screen.findByText('Summer Lights Festival')).toBeInTheDocument();
  });

  it('sends the mock user on every request', async () => {
    localStorage.setItem('currentUser', 'bob');
    let userHeader: string | null = null;
    server.use(
      http.get('*/api/events', ({ request }) => {
        userHeader = request.headers.get('x-user-id');
        return HttpResponse.json([]);
      }),
    );

    renderWithProviders(<EventsPage />);

    expect(await screen.findByText('No concerts on sale right now.')).toBeInTheDocument();
    expect(userHeader).toBe('bob');
  });
});
