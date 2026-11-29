import { describe, it, expect, beforeEach } from "vitest";
import { render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import MonthReview from "./MonthReview";
import Toast from "./Toast";
import { db } from "../db/db";
import { addMonths, monthKey, monthLabel, todayISO } from "../lib/format";

const current = monthKey(todayISO());
const past = addMonths(current, -2);

async function seed() {
  for (const t of [db.transactions, db.categories, db.brackets, db.settings, db.budgetHistory, db.splitShares, db.recurring]) await t.clear();
  const bracketId = (await db.brackets.add({ name: "Expenditure", icon: "💳", color: "#111111", kind: "spend" })) as number;
  const food = (await db.categories.add({ name: "Food", icon: "🍲", color: "#aa0000", budget: 4000, bracketId })) as number;
  await db.budgetHistory.add({ categoryId: food, month: addMonths(current, -4), budget: 4000, origin: "migrated", createdAt: 1 });
  await db.transactions.add({ type: "expense", amount: 4500, categoryId: food, date: `${past}-10`, createdAt: 2 });
  return { food };
}

const renderReview = (month: string) =>
  render(
    <>
      <MonthReview month={month} currency="₹" onOpenCategory={() => {}} />
      <Toast />
    </>,
  );

beforeEach(seed);

describe("MonthReview — edit caps of a closed month", () => {
  it("changes only that month's cap", async () => {
    const { food } = await seed();
    const user = userEvent.setup();
    renderReview(past);

    await user.click(await screen.findByRole("button", { name: `Edit caps for ${monthLabel(past)}` }));
    const input = await screen.findByLabelText(`Food cap for ${monthLabel(past)}`);
    expect(input).toHaveValue(4000);
    await user.clear(input);
    await user.type(input, "5000");
    await user.click(screen.getByRole("button", { name: "Save caps" }));

    expect(await screen.findByText(`Caps updated for ${monthLabel(past)}.`)).toBeInTheDocument();
    const rows = await db.budgetHistory.where("categoryId").equals(food).toArray();
    expect(rows.find((r) => r.month === past)?.budget).toBe(5000);
    expect((await db.categories.get(food))?.budget).toBe(4000); // live cap untouched
    // The month after is held at what it was, not dragged to 5,000.
    expect(rows.find((r) => r.month === addMonths(past, 1))?.budget).toBe(4000);
  });

  it("Cancel changes nothing", async () => {
    const { food } = await seed();
    const user = userEvent.setup();
    renderReview(past);
    await user.click(await screen.findByRole("button", { name: `Edit caps for ${monthLabel(past)}` }));
    const input = await screen.findByLabelText(`Food cap for ${monthLabel(past)}`);
    await user.clear(input);
    await user.type(input, "1");
    await user.click(screen.getByRole("button", { name: "Cancel" }));
    expect(await db.budgetHistory.where("categoryId").equals(food).count()).toBe(1);
    await waitFor(() => expect(screen.queryByLabelText(/cap for/)).not.toBeInTheDocument());
  });

  it("is not offered for the current month", async () => {
    renderReview(current);
    await screen.findByText(/Budgeted/);
    expect(screen.queryByRole("button", { name: /Edit caps/ })).not.toBeInTheDocument();
  });
});
