import { screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { http, HttpResponse } from 'msw';
import { describe, expect, it, vi } from 'vitest';
import { renderWithProviders } from '../test/render';
import { server } from '../test/server';
import { Layout } from './Layout';

describe('Layout', () => {
  it('resets the demo data after the user confirms', async () => {
    const reset = vi.fn(() => new HttpResponse(null, { status: 204 }));
    server.use(http.post('*/api/demo/reset', reset));
    vi.spyOn(window, 'confirm').mockReturnValue(true);

    renderWithProviders(<Layout />);
    await userEvent.click(screen.getByRole('button', { name: 'Reset demo data' }));

    await waitFor(() => expect(reset).toHaveBeenCalledOnce());
  });

  it('does nothing if the user does not confirm', async () => {
    const reset = vi.fn(() => new HttpResponse(null, { status: 204 }));
    server.use(http.post('*/api/demo/reset', reset));
    vi.spyOn(window, 'confirm').mockReturnValue(false);

    renderWithProviders(<Layout />);
    await userEvent.click(screen.getByRole('button', { name: 'Reset demo data' }));

    expect(reset).not.toHaveBeenCalled();
  });

  it('explains when the server has reset turned off', async () => {
    server.use(
      http.post('*/api/demo/reset', () => HttpResponse.json({ error: { code: 'NOT_FOUND' } }, { status: 404 })),
    );
    vi.spyOn(window, 'confirm').mockReturnValue(true);
    const alert = vi.spyOn(window, 'alert').mockImplementation(() => {});

    renderWithProviders(<Layout />);
    await userEvent.click(screen.getByRole('button', { name: 'Reset demo data' }));

    await waitFor(() => expect(alert).toHaveBeenCalledWith('Reset is turned off on this server (DEMO_RESET).'));
  });
});
