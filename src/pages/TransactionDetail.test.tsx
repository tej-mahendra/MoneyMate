import { describe, it, expect, beforeEach } from 'vitest';
import { render, screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { MemoryRouter, Routes, Route } from 'react-router-dom';
import TransactionDetail from './TransactionDetail';
import { db } from '../db/db';

beforeEach(async () => {
  await db.transactions.clear();
  await db.categories.clear();
  await db.brackets.clear();
  await db.splitShares.clear();
});

function renderDetail(id: number) {
  return render(
    <MemoryRouter initialEntries={[`/transaction/${id}`]}>
      <Routes>
        <Route path="/transaction/:id" element={<TransactionDetail currency="₹" />} />
        <Route path="/owed" element={<div>Owed to you screen</div>} />
      </Routes>
    </MemoryRouter>,
  );
}

async function seed(amount: number) {
  const bracketId = await db.brackets.add({ name: 'Expenditure', icon: '💳', color: '#7C93F0', kind: 'spend' });
  const categoryId = await db.categories.add({ name: 'Rent', icon: '🏠', color: '#F0B94D', budget: 20000, bracketId });
  return db.transactions.add({ type: 'expense', amount, categoryId, date: '2026-12-06', createdAt: Date.now(), paymentMethod: 'UPI' });
}

describe('TransactionDetail — split breakdown', () => {
  it('shows paid total, your share and a card per person for an existing split', async () => {
    const id = (await seed(0)) as number;
    await db.splitShares.bulkAdd([
      { transactionId: id, personName: 'Ravi', amountOwed: 8000, amountSettled: 3000, createdAt: 1 },
      { transactionId: id, personName: 'Kiran', amountOwed: 8000, amountSettled: 8000, createdAt: 2 },
    ]);
    renderDetail(id);

    expect(await screen.findByTestId('detail-paid')).toHaveTextContent('You paid ₹16,000 · your share ₹0');
    const card = screen.getByTestId('split-card');
    expect(within(card).getByText('Ravi')).toBeInTheDocument();
    expect(within(card).getByText('Partial')).toBeInTheDocument();
    expect(within(card).getByText('Settled')).toBeInTheDocument();
    expect(within(card).getByText('₹5,000 left')).toBeInTheDocument();
    expect(screen.getByText('Total paid:')).toBeInTheDocument();
  });

  it('links to Owed to you', async () => {
    const id = (await seed(400)) as number;
    await db.splitShares.add({ transactionId: id, personName: 'Ravi', amountOwed: 800, amountSettled: 0, createdAt: 1 });
    renderDetail(id);
    await userEvent.click(await screen.findByText(/View in Owed to you/));
    expect(await screen.findByText('Owed to you screen')).toBeInTheDocument();
  });

  it('shows nothing extra for a normal expense', async () => {
    const id = (await seed(500)) as number;
    renderDetail(id);
    expect(await screen.findByText('Expense details')).toBeInTheDocument();
    expect(screen.queryByTestId('split-card')).not.toBeInTheDocument();
    expect(screen.queryByTestId('detail-paid')).not.toBeInTheDocument();
    expect(screen.queryByText('Total paid:')).not.toBeInTheDocument();
  });
});
