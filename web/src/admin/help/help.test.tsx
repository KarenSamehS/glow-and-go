import { screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { describe, expect, it } from 'vitest';
import { openDashboard, Refusal } from '../test-dashboard.tsx';

const ASK = 'POST /admin/help/ask';
const ANSWER = {
  answer: 'Move it once every item has arrived [1].',
  sources: [
    {
      number: 1,
      heading: 'Orders › Statuses',
      excerpt: 'An order moves to Arrived when its batch arrives.',
      cited: true,
    },
    {
      number: 2,
      heading: 'Batches',
      excerpt: 'A batch is one SHEIN order.',
      cited: false,
    },
  ],
};

const ask = async (text: string) => {
  await userEvent.type(await screen.findByLabelText('Your question'), text);
  await userEvent.click(screen.getByRole('button', { name: 'Ask' }));
};

describe('Help', () => {
  it('is in the menu', async () => {
    openDashboard('/admin');
    expect(await screen.findByRole('link', { name: 'Help' })).toHaveAttribute(
      'href',
      '/admin/help',
    );
  });

  it('asks, then shows the answer and the sections it came from', async () => {
    const { changes } = openDashboard('/admin/help', { [ASK]: ANSWER });
    await ask('  When is an order Arrived?  ');
    expect(
      await screen.findByText('Move it once every item has arrived [1].'),
    ).toBeVisible();
    expect(changes).toEqual([
      expect.objectContaining({
        request: ASK,
        body: { question: 'When is an order Arrived?' },
      }),
    ]);
    expect(screen.getByText('From the guide')).toBeVisible();
    expect(screen.getByText('[1] Orders › Statuses')).toBeVisible();
    expect(screen.getByText('Also found, not used')).toBeVisible();
    expect(screen.getByText('[2] Batches')).toBeVisible();
  });

  it('does not send an empty question', async () => {
    const { changes } = openDashboard('/admin/help');
    await userEvent.click(await screen.findByRole('button', { name: 'Ask' }));
    expect(await screen.findByText('Type a question.')).toBeVisible();
    expect(changes).toHaveLength(0);
  });

  it('says why when the assistant is off', async () => {
    openDashboard('/admin/help', {
      [ASK]: new Refusal(
        503,
        'The help assistant is off. It needs GEMINI_API_KEY: see api/.env.example.',
      ),
    });
    await ask('Refunds?');
    expect(
      await screen.findByText(/The help assistant is off\./),
    ).toHaveAttribute('role', 'alert');
  });
});
