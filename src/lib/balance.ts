import type { SplitShare, Transaction } from "../db/db";
import { addMonths, monthKey, roundMoney } from "./format";

/**
 * "Money in hand": what is actually left in the bank after everything logged —
 * spending, savings, investments and one-off purchases all leave the account.
 *
 *  - This month left = this month's income (fixed monthly income + income
 *    logged so far) − everything paid out so far this month.
 *  - Total left      = the balance the person last confirmed (the anchor) plus
 *    everything that happened since. Until they confirm one, it is the sum of
 *    every month's left from the first logged entry onwards — what is left of
 *    everything logged, which equals the real account only if the account
 *    started at zero and every entry was logged.
 *
 * Only entries dated today or earlier count, so a future-dated entry never
 * moves the number before it happens.
 *
 * A split expense is stored as your share only, but you paid the whole bill:
 * whatever friends haven't paid back yet is money out of the account too.
 */
export interface BalanceInput {
  transactions: Transaction[];
  splitShares: SplitShare[];
  /** Fixed income that counts automatically every month (Settings). */
  monthlyIncome: number;
  today: string;
  anchorAmount?: number;
  anchorDate?: string;
  anchorAt?: number;
}

export interface BalanceFigures {
  monthLeft: number;
  totalLeft: number;
  /** "anchor" = built from a balance the person confirmed; "history" = the sum
   *  of every logged month, with `since` the first month counted. */
  source: "anchor" | "history";
  since?: string;
}

export function computeBalance(input: BalanceInput): BalanceFigures {
  const { transactions, splitShares, monthlyIncome, today } = input;

  const unsettled = new Map<number, number>();
  for (const sh of splitShares) {
    const open = Math.max(0, sh.amountOwed - sh.amountSettled);
    unsettled.set(sh.transactionId, (unsettled.get(sh.transactionId) ?? 0) + open);
  }
  const outOf = (t: Transaction) => t.amount + (t.id != null ? unsettled.get(t.id) ?? 0 : 0);

  const cur = monthKey(today);
  let monthIn = Math.max(0, monthlyIncome);
  let monthOut = 0;
  for (const t of transactions) {
    if (t.date > today || monthKey(t.date) !== cur) continue;
    if (t.type === "income") monthIn += t.amount;
    else monthOut += outOf(t);
  }
  const monthLeft = roundMoney(monthIn - monthOut);

  const { anchorAmount, anchorDate } = input;
  if (typeof anchorAmount !== "number" || !anchorDate) {
    let first = cur;
    for (const t of transactions) {
      if (t.date <= today && monthKey(t.date) < first) first = monthKey(t.date);
    }
    let total = 0;
    for (let m = first; m <= cur; m = addMonths(m, 1)) total += Math.max(0, monthlyIncome);
    for (const t of transactions) {
      if (t.date > today) continue;
      total += t.type === "income" ? t.amount : -outOf(t);
    }
    return { monthLeft, totalLeft: roundMoney(total), source: "history", since: first };
  }
  const anchorAt = input.anchorAt ?? 0;

  let delta = 0;
  for (const t of transactions) {
    if (t.date > today) continue;
    // After the anchor day, or later the same day than the confirmation —
    // anything dated earlier was already in the balance the person typed in.
    const after = t.date > anchorDate || (t.date === anchorDate && t.createdAt > anchorAt);
    if (!after) continue;
    delta += t.type === "income" ? t.amount : -outOf(t);
  }

  // Fixed monthly income lands once per month that began after the anchor.
  let months = 0;
  for (let m = addMonths(monthKey(anchorDate), 1); m <= cur; m = addMonths(m, 1)) months++;

  return {
    monthLeft,
    totalLeft: roundMoney(anchorAmount + delta + Math.max(0, monthlyIncome) * months),
    source: "anchor",
  };
}
