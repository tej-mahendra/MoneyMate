import { describe, it, expect } from "vitest";
import type { SplitShare, Transaction } from "../db/db";
import { groupSharesByTransaction, splitNames, summarizeSplit } from "./splitSummary";

const tx = (over: Partial<Transaction> = {}): Transaction => ({
  id: 1,
  type: "expense",
  amount: 400,
  categoryId: 1,
  date: "2026-12-04",
  createdAt: 0,
  ...over,
});
const share = (over: Partial<SplitShare> = {}): SplitShare => ({
  id: 1,
  transactionId: 1,
  personName: "Ravi",
  amountOwed: 800,
  amountSettled: 0,
  createdAt: 0,
  ...over,
});

describe("summarizeSplit", () => {
  it("returns null when there are no shares or it is income", () => {
    expect(summarizeSplit(tx(), [])).toBeNull();
    expect(summarizeSplit(tx(), undefined)).toBeNull();
    expect(summarizeSplit(tx({ type: "income" }), [share()])).toBeNull();
  });

  it("derives paid total, share and an owed status", () => {
    const s = summarizeSplit(tx(), [share()])!;
    expect(s.paid).toBe(1200);
    expect(s.myShare).toBe(400);
    expect(s.leftTotal).toBe(800);
    expect(s.status).toBe("owed");
  });

  it("handles a ₹0 share (paid entirely for others)", () => {
    const s = summarizeSplit(tx({ amount: 0 }), [share({ amountOwed: 900 })])!;
    expect(s.paid).toBe(900);
    expect(s.myShare).toBe(0);
  });

  it("reports partial and settled per person and overall", () => {
    const s = summarizeSplit(tx({ amount: 0 }), [
      share({ id: 1, personName: "Ravi", amountOwed: 8000, amountSettled: 3000 }),
      share({ id: 2, personName: "Kiran", amountOwed: 8000, amountSettled: 8000 }),
    ])!;
    expect(s.people.map((p) => p.status)).toEqual(["partial", "settled"]);
    expect(s.status).toBe("partial");
    expect(s.settledTotal).toBe(11000);
    expect(s.leftTotal).toBe(5000);
    const done = summarizeSplit(tx(), [share({ amountSettled: 800 })])!;
    expect(done.status).toBe("settled");
  });

  it("clamps over-settled rows and ignores float dust", () => {
    const s = summarizeSplit(tx(), [share({ amountOwed: 33.33, amountSettled: 33.330000001 })])!;
    expect(s.people[0].settled).toBe(33.33);
    expect(s.status).toBe("settled");
  });
});

describe("helpers", () => {
  it("groups shares by transaction", () => {
    const m = groupSharesByTransaction([share({ id: 1 }), share({ id: 2, transactionId: 2 }), share({ id: 3 })]);
    expect(m.get(1)).toHaveLength(2);
    expect(m.get(2)).toHaveLength(1);
  });
  it("shortens long name lists", () => {
    const p = (n: string) => summarizeSplit(tx(), [share({ personName: n })])!.people[0];
    expect(splitNames([p("Ravi"), p("Kiran")])).toBe("Ravi, Kiran");
    expect(splitNames([p("Ravi"), p("Kiran"), p("Asha")])).toBe("Ravi +2");
  });
});
