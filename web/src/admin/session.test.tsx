import { screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { describe, expect, it } from 'vitest';
import { openDashboard, Refusal } from './test-dashboard.tsx';

const NO_ORDERS = { orders: [], page: 1, pageSize: 20, total: 0 };
const LIST = 'GET /admin/orders?page=1';

describe('Logging in to the dashboard', () => {
  it('opens at once while the login still counts', async () => {
    const { reads } = openDashboard('/admin', { [LIST]: NO_ORDERS });
    expect(
      await screen.findByRole('heading', { name: 'Customer orders' }),
    ).toBeVisible();
    await waitFor(() =>
      expect(reads.find(({ request }) => request === LIST)?.token).toBe(
        'Bearer token-1',
      ),
    );
  });

  it('asks for the password, and shows no orders without it', async () => {
    const answers = {
      'POST /admin/auth/refresh': new Refusal(401),
      'POST /admin/auth/login': new Refusal(401) as unknown,
      [LIST]: NO_ORDERS,
    };
    const { reads } = openDashboard('/admin', answers);
    await userEvent.type(await screen.findByLabelText('Email'), 'me@test.com');
    await userEvent.type(screen.getByLabelText('Password'), 'wrong');
    const logIn = screen.getByRole('button', { name: 'Log in' });
    await userEvent.click(logIn);
    expect(await screen.findByRole('alert')).toHaveTextContent(
      'The email or the password is wrong',
    );
    expect(reads).toHaveLength(0);

    answers['POST /admin/auth/login'] = { accessToken: 'token-2' };
    await userEvent.click(logIn);
    expect(
      await screen.findByRole('heading', { name: 'Customer orders' }),
    ).toBeVisible();
  });

  it('gets a new token when the old one runs out, and repeats the request', async () => {
    let tokens = 0;
    openDashboard('/admin', {
      'POST /admin/auth/refresh': () => ({ accessToken: `token-${++tokens}` }),
      [LIST]: ({ token }: { token: string }) =>
        token === 'Bearer token-1' ? new Refusal(401) : NO_ORDERS,
    });
    expect(await screen.findByText(/No customer orders/)).toBeVisible();
  });

  it('goes back to the login when it has ended', async () => {
    let isFirst = true;
    openDashboard('/admin', {
      'POST /admin/auth/refresh': () => {
        const answer = isFirst ? { accessToken: 'token-1' } : new Refusal(401);
        isFirst = false;
        return answer;
      },
      [LIST]: new Refusal(401),
    });
    expect(await screen.findByLabelText('Password')).toBeVisible();
  });

  it('offers to try again when there is no connection', async () => {
    const answers: Record<string, unknown> = {
      'POST /admin/auth/refresh': () => {
        throw new TypeError('Failed to fetch');
      },
      [LIST]: NO_ORDERS,
    };
    openDashboard('/admin', answers);
    const again = await screen.findByRole(
      'button',
      { name: 'Try again' },
      { timeout: 5000 },
    );
    expect(screen.queryByLabelText('Password')).not.toBeInTheDocument();
    answers['POST /admin/auth/refresh'] = { accessToken: 'token-1' };
    await userEvent.click(again);
    expect(
      await screen.findByRole('heading', { name: 'Customer orders' }),
    ).toBeVisible();
  });

  it('logs out', async () => {
    openDashboard('/admin', {
      [LIST]: NO_ORDERS,
      'POST /admin/auth/logout': undefined,
    });
    await userEvent.click(
      await screen.findByRole('button', { name: 'Log out' }),
    );
    expect(await screen.findByLabelText('Password')).toBeVisible();
  });
});
