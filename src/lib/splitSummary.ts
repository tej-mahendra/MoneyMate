import type { SplitShare, Transaction } from "../db/db";
import { roundMoney } from "./format";

export type SplitStatus = "owed" | "partial" | "settled";

export interface SplitPerson {
  personName: string;
  owed: number;
  settled: number;
  left: number;
  status: SplitStatus;
}

export interface SplitSummary {
  /** What actually left the account: your share plus everything others owe. */
  paid: number;
  /** What counts as your spending (the transaction's own amount). */
  myShare: number;
  owedTotal: number;
  settledTotal: number;
  leftTotal: number;
  status: SplitStatus;
  people: SplitPerson[];
}

const EPS = 0.005;

function statusOf(owed: number, settled: number): SplitStatus {
  if (owed - settled <= EPS) return "settled";
  return settled > EPS ? "partial" : "owed";
}

/** Groups share rows by the transaction they belong to, so a list screen can
 *  look each row's shares up without re-filtering the whole table per row. */
export function groupSharesByTransaction(shares: SplitShare[]): Map<number, SplitShare[]> {
  const map = new Map<number, SplitShare[]>();
  for (const s of shares) {
    const list = map.get(s.transactionId);
    if (list) list.push(s);
    else map.set(s.transactionId, [s]);
  }
  return map;
}

/** Derives everything the UI shows about a split purely from the existing
 *  data (the transaction's own share + its SplitShare rows), so it works the
 *  same for splits added before this view existed. Returns null for a
 *  transaction with no shares. */
export function summarizeSplit(tx: Transaction, shares: SplitShare[] | undefined): SplitSummary | null {
  if (tx.type !== "expense" || !shares || shares.length === 0) return null;
  const people: SplitPerson[] = shares.map((s) => {
    const owed = roundMoney(s.amountOwed);
    const settled = roundMoney(Math.min(Math.max(0, s.amountSettled), owed));
    return {
      personName: s.personName,
      owed,
      settled,
      left: roundMoney(owed - settled),
      status: statusOf(owed, settled),
    };
  });
  const owedTotal = roundMoney(people.reduce((a, p) => a + p.owed, 0));
  const settledTotal = roundMoney(people.reduce((a, p) => a + p.settled, 0));
  return {
    paid: roundMoney(tx.amount + owedTotal),
    myShare: tx.amount,
    owedTotal,
    settledTotal,
    leftTotal: roundMoney(owedTotal - settledTotal),
    status: statusOf(owedTotal, settledTotal),
    people,
  };
}

/** "Ravi", "Ravi, Kiran", or "Ravi +2" — short enough for a list row. */
export function splitNames(people: SplitPerson[]): string {
  const names = people.map((p) => p.personName);
  if (names.length <= 2) return names.join(", ");
  return `${names[0]} +${names.length - 1}`;
}
