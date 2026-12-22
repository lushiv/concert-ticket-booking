import { screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { http, HttpResponse } from 'msw';
import { describe, expect, it } from 'vitest';
import type { EventSummary } from '../api/types';
import { eventDetails } from '../test/fixtures';
import { renderWithProviders } from '../test/render';
import { server } from '../test/server';
import { EventsPage } from './EventsPage';

const { maxTicketsPerTier: _max, tiers: _tiers, ...newYork } = eventDetails;
const kathmandu: EventSummary = {
  ...newYork,
  id: '1d2e3f40-5a6b-4c7d-8e9f-0a1b2c3d4e5f',
  name: 'Himalayan Rock Fest',
  venue: 'Tundikhel Open Grounds',
  city: 'Kathmandu, Nepal',
  timezone: 'Asia/Kathmandu',
  startsAt: '2027-02-20T11:15:00.000Z',
};

describe('EventsPage', () => {
  it('lists events in each venue’s local time with a link to each one', async () => {
    server.use(http.get('*/api/events', () => HttpResponse.json([newYork, kathmandu])));

    renderWithProviders(<EventsPage />);

    expect(screen.getByRole('status')).toHaveTextContent('Loading events');
    const link = await screen.findByRole('link', { name: /New Year's Eve Countdown Live/ });
    expect(link).toHaveAttribute('href', `/events/${newYork.id}`);
    // 02:00 UTC on Jan 1 is still New Year's Eve in New York.
    expect(link).toHaveTextContent('Thu · 9:00 PM');
    expect(screen.getByRole('link', { name: /Himalayan Rock Fest/ })).toHaveTextContent('Sat · 5:00 PM');
  });

  it('filters events by city', async () => {
    server.use(http.get('*/api/events', () => HttpResponse.json([newYork, kathmandu])));

    renderWithProviders(<EventsPage />);
    await userEvent.type(await screen.findByRole('searchbox', { name: 'Search events' }), 'kathmandu');

    expect(screen.getByRole('link', { name: /Himalayan Rock Fest/ })).toBeInTheDocument();
    expect(screen.queryByRole('link', { name: /New Year's Eve/ })).not.toBeInTheDocument();
  });

  it('shows an error and recovers on retry', async () => {
    let calls = 0;
    server.use(
      http.get('*/api/events', () =>
        ++calls === 1
          ? HttpResponse.json({ error: { code: 'INTERNAL_ERROR' } }, { status: 500 })
          : HttpResponse.json([newYork]),
      ),
    );

    renderWithProviders(<EventsPage />);

    expect(await screen.findByRole('alert')).toHaveTextContent('Could not load events.');
    await userEvent.click(screen.getByRole('button', { name: 'Try again' }));
    expect(await screen.findByText("New Year's Eve Countdown Live")).toBeInTheDocument();
  });
});
