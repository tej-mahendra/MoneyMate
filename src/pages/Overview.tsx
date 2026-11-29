import { useLiveQuery } from "dexie-react-hooks";
import { EMPTY_LIST } from "../lib/stable";
import BalanceCard from "../components/BalanceCard";
import { useNavigate } from "react-router-dom";
import { db, type Bracket, type BracketKind } from "../db/db";
import {
  fmtMoney,
  monthKey,
  monthLabel,
  todayISO,
  shortDate,
  iconBadgeStyle,
} from "../lib/format";
import {
  Wallet,
  HelpCircle,
  Plus,
  ChevronRight,
  HandCoins,
  Check,
} from "lucide-react";

const KIND_ORDER: Record<BracketKind, number> = {
  spend: 0,
  allocation: 1,
  one_off: 2,
  income: 3,
};

/**
 * Home — the landing screen ("/"), and the top of the hierarchy: income →
 * brackets (Expenditure / Savings / Investments / Income / any custom ones)
 * → drill into a bracket's own page for its Rent/Food/Portfolio/Gold/etc.
 * sub-category detail. "Money you haven't given a job to" lives front and
 * center here, not buried behind a tap from a category-level screen.
 */
export default function Overview({
  currency,
  monthlyIncome,
}: {
  currency: string;
  monthlyIncome: number;
}) {
  const navigate = useNavigate();
  const curMonth = monthKey(todayISO());

  const brackets = (useLiveQuery(() => db.brackets.toArray(), []) ?? [])
    .filter((b) => !b.archived)
    .sort((a, b) => KIND_ORDER[a.kind] - KIND_ORDER[b.kind] || a.id! - b.id!);
  const allCats = useLiveQuery(() => db.categories.toArray(), []) ?? EMPTY_LIST;
  const txs = useLiveQuery(() => db.transactions.toArray(), []) ?? EMPTY_LIST;
  const monthTx = txs.filter((t) => monthKey(t.date) === curMonth);

  const activeCats = allCats.filter((c) => !c.archived);
  const catsByBracket = new Map<number, typeof activeCats>();
  for (const c of activeCats) {
    const list = catsByBracket.get(c.bracketId) ?? [];
    list.push(c);
    catsByBracket.set(c.bracketId, list);
  }

  function bracketFigures(bracket: Bracket) {
    const cats = catsByBracket.get(bracket.id!) ?? [];
    const catIds = new Set(cats.map((c) => c.id));
    const relevantType = bracket.kind === "income" ? "income" : "expense";
    const target = cats.reduce((s, c) => s + c.budget, 0);
    const actual = monthTx
      .filter((t) => t.type === relevantType && catIds.has(t.categoryId))
      .reduce((s, t) => s + t.amount, 0);
    return { target, actual, categoryCount: cats.length };
  }

  const spendBrackets = brackets.filter((b) => b.kind === "spend");
  const allocationBrackets = brackets.filter((b) => b.kind === "allocation");
  const incomeBrackets = brackets.filter((b) => b.kind === "income");
  const oneOffBrackets = brackets.filter((b) => b.kind === "one_off");

  const spendActualTotal = spendBrackets.reduce(
    (s, b) => s + bracketFigures(b).actual,
    0,
  );
  const allocationActualTotal = allocationBrackets.reduce(
    (s, b) => s + bracketFigures(b).actual,
    0,
  );
  // Big irregular purchases: real money out this month, but no budget and
  // never part of the monthly spend — only of what's actually left.
  const oneOffActualTotal = oneOffBrackets.reduce(
    (s, b) => s + bracketFigures(b).actual,
    0,
  );
  const loggedIncome = incomeBrackets.reduce(
    (s, b) => s + bracketFigures(b).actual,
    0,
  );
  const totalIncome = monthlyIncome + loggedIncome;
  // Unbudgeted/other spend — real money out, but not tied to (or not
  // capped by) any spend-bracket category: a spend category left at 0
  // budget, or a transaction whose category was deleted/never set.
  const cappedCategoryIds = new Set(
    spendBrackets.flatMap((b) =>
      (catsByBracket.get(b.id!) ?? [])
        .filter((c) => c.budget > 0)
        .map((c) => c.id),
    ),
  );
  const allocationCategoryIds = new Set(
    [...allocationBrackets, ...oneOffBrackets].flatMap((b) =>
      (catsByBracket.get(b.id!) ?? []).map((c) => c.id),
    ),
  );
  const unbudgetedTx = monthTx.filter(
    (t) =>
      t.type === "expense" &&
      !allocationCategoryIds.has(t.categoryId) &&
      !cappedCategoryIds.has(t.categoryId),
  );
  const unbudgetedSpent = unbudgetedTx.reduce((s, t) => s + t.amount, 0);

  // Expenses that sit outside every spend / allocation / one-off bracket (a
  // deleted or archived category or bracket) — still real money out.
  const bracketedCategoryIds = new Set(
    [...spendBrackets, ...allocationBrackets, ...oneOffBrackets].flatMap((b) =>
      (catsByBracket.get(b.id!) ?? []).map((c) => c.id),
    ),
  );
  const orphanSpent = monthTx
    .filter((t) => t.type === "expense" && !bracketedCategoryIds.has(t.categoryId))
    .reduce((s, t) => s + t.amount, 0);

  // "Allocated" on the summary tile is the complement of "Unallocated" —
  // every rupee that already has a job. For a spend cap or an allocation
  // target that is the plan (a savings target set during onboarding reads as
  // allocated immediately, before any money has moved) — unless more than the
  // plan has actually gone out, in which case what went out is what's taken.
  // A one-off purchase has no plan, so it takes exactly what it cost.
  // Result: Unallocated can never be higher than "Left right now"; the only
  // difference is budget you haven't used yet, which stays reserved.
  const committed = (b: Bracket) => {
    const f = bracketFigures(b);
    return Math.max(f.target, f.actual);
  };
  const allocatedTotal =
    spendBrackets.reduce((s, b) => s + committed(b), 0) +
    allocationBrackets.reduce((s, b) => s + committed(b), 0) +
    oneOffActualTotal +
    orphanSpent;

  // Not month-scoped like everything above — a debt from a dinner two
  // months ago is still owed today, so this deliberately looks at every
  // split share ever logged, not just this month's.
  const splitShares = useLiveQuery(() => db.splitShares.toArray(), []) ?? EMPTY_LIST;
  const owedToYou = splitShares.reduce(
    (s, sh) => s + (sh.amountOwed - sh.amountSettled),
    0,
  );

  // Build per-person split summary for the home screen's owed section
  const txByIdAll = new Map(txs.map((t) => [t.id, t]));
  const catByIdAll = new Map(allCats.map((c) => [c.id, c]));
  type OwedPerson = {
    key: string;
    name: string;
    outstanding: number;
    totalOwed: number;
    shareCount: number;
    recentCat: string;
    recentDate: string;
  };
  const owedByPerson = new Map<string, OwedPerson>();
  for (const sh of splitShares) {
    const key = sh.personName.trim().toLowerCase();
    const entry = owedByPerson.get(key) ?? {
      key,
      name: sh.personName.trim(),
      outstanding: 0,
      totalOwed: 0,
      shareCount: 0,
      recentCat: "",
      recentDate: "",
    };
    entry.outstanding += sh.amountOwed - sh.amountSettled;
    entry.totalOwed += sh.amountOwed;
    entry.shareCount += 1;
    // Track most recent for context
    const tx = txByIdAll.get(sh.transactionId);
    if (tx) {
      const cat = catByIdAll.get(tx.categoryId);
      if (!entry.recentDate || tx.date > entry.recentDate) {
        entry.recentCat = cat ? `${cat.icon} ${cat.name}` : "Uncategorized";
        entry.recentDate = tx.date;
      }
    }
    owedByPerson.set(key, entry);
  }
  const owedPeopleList = [...owedByPerson.values()];
  const owedOutstanding = owedPeopleList
    .filter((p) => p.outstanding > 0.005)
    .sort((a, b) => b.outstanding - a.outstanding);
  const owedSettled = owedPeopleList
    .filter((p) => p.outstanding <= 0.005)
    .sort((a, b) => a.name.localeCompare(b.name));
  const hasAnySplits = splitShares.length > 0;

  function personInitials(name: string) {
    const parts = name.trim().split(/\s+/);
    if (parts.length >= 2) return (parts[0][0] + parts[1][0]).toUpperCase();
    return name.trim().slice(0, 2).toUpperCase();
  }

  const trackIncome = totalIncome > 0;
  const unallocated = totalIncome - allocatedTotal;
  // Every expense counted once: bracketed spend, savings, one-offs, and
  // whatever sits outside the brackets.
  const actualLeftover =
    totalIncome -
    spendActualTotal -
    allocationActualTotal -
    oneOffActualTotal -
    orphanSpent;

  function bracketSubtitle(bracket: Bracket, target: number, actual: number) {
    if (bracket.kind === "income")
      return `${fmtMoney(actual, currency)} logged this month`;
    if (bracket.kind === "one_off")
      return `${fmtMoney(actual, currency)} this month · outside monthly spend`;
    if (target === 0)
      return `${fmtMoney(actual, currency)} spent, no target set`;
    const left = target - actual;
    if (bracket.kind === "spend") {
      return left >= 0
        ? `${fmtMoney(actual, currency)} spent of ${fmtMoney(target, currency)}`
        : `${fmtMoney(-left, currency)} over ${fmtMoney(target, currency)} budget`;
    }
    return `${fmtMoney(actual, currency)} of ${fmtMoney(target, currency)} target`;
  }

  const HOME_OWED_LIMIT = 3;
  const totalOwedPeopleCount = owedPeopleList.length;
  const displayedOutstanding = owedOutstanding.slice(0, HOME_OWED_LIMIT);
  const remainingSlots = HOME_OWED_LIMIT - displayedOutstanding.length;
  const displayedSettled =
    remainingSlots > 0 ? owedSettled.slice(0, remainingSlots) : [];
  const hasMoreOwed =
    totalOwedPeopleCount >
    displayedOutstanding.length + displayedSettled.length;

  return (
    <>
      <header className="topbar">
        <div className="eyebrow">Money Mate</div>
        <h1>Home</h1>
        <div className="sub">{monthLabel(curMonth)} · where income went</div>
      </header>
      <div className="content">
        {trackIncome ? (
          <div className="grid-3">
            <div>
              <div className="label">Income</div>
              <div className="value">{fmtMoney(totalIncome, currency)}</div>
            </div>
            <div>
              <div className="label">Allocated</div>
              <div className="value">{fmtMoney(allocatedTotal, currency)}</div>
            </div>
            <div className={unallocated < 0 ? "neg" : "pos"}>
              <div className="label">Unallocated</div>
              <div className="value">{fmtMoney(unallocated, currency)}</div>
            </div>
          </div>
        ) : (
          <div
            className="card"
            style={{ display: "flex", gap: 10, alignItems: "flex-start" }}
          >
            <HelpCircle
              size={18}
              style={{ color: "var(--ink-faint)", flexShrink: 0, marginTop: 2 }}
            />
            <div className="muted" style={{ fontSize: 12.5, lineHeight: 1.5 }}>
              No income set — each bracket below still tracks its own
              spend/target. Set a monthly income in{" "}
              <button
                style={{
                  font: "inherit",
                  color: "var(--ink)",
                  fontWeight: 600,
                  textDecoration: "underline",
                  padding: 0,
                  background: "none",
                  border: "none",
                  cursor: "pointer",
                }}
                onClick={() => navigate("/settings")}
              >
                Settings
              </button>{" "}
              to see income, allocations, and what's left unallocated, all
              together.
            </div>
          </div>
        )}

        <BalanceCard currency={currency} monthlyIncome={monthlyIncome} />

        <div className="card owed-home-section">
          <div className="owed-header">
            <h2>
              <HandCoins size={18} />
              Owed to you
            </h2>
            {owedToYou > 0.005 && (
              <span className="owed-total-badge">
                {fmtMoney(owedToYou, currency)}
              </span>
            )}
          </div>

          {!hasAnySplits ? (
            <div className="empty" style={{ padding: "24px 12px" }}>
              <div className="glyph">
                <HandCoins size={28} strokeWidth={1.5} />
              </div>
              Split an expense next time you cover the bill — who owes what shows up here.
            </div>
          ) : (
            <>
              {displayedOutstanding.map((p) => (
                <div
                  key={p.key}
                  className="owed-mini-person"
                  onClick={() => navigate("/owed")}
                >
                  <div className="person-avatar">
                    {personInitials(p.name)}
                  </div>
                  <div className="owed-mini-info">
                    <div className="owed-mini-name">{p.name}</div>
                    <div className="owed-mini-sub">
                      {p.shareCount} expense{p.shareCount === 1 ? "" : "s"}
                      {p.recentCat ? ` · ${p.recentCat}` : ""}
                    </div>
                  </div>
                  <div className="owed-mini-amt">
                    {fmtMoney(p.outstanding, currency)}
                  </div>
                </div>
              ))}

              {displayedSettled.length > 0 && displayedOutstanding.length > 0 && (
                <div
                  style={{
                    borderTop: "1px solid var(--surface-border)",
                    marginTop: 4,
                    paddingTop: 4,
                  }}
                />
              )}

              {displayedSettled.map((p) => (
                <div
                  key={p.key}
                  className="owed-mini-person"
                  onClick={() => navigate("/owed")}
                  style={{ opacity: 0.65 }}
                >
                  <div className="person-avatar settled">
                    {personInitials(p.name)}
                  </div>
                  <div className="owed-mini-info">
                    <div className="owed-mini-name">{p.name}</div>
                    <div className="owed-mini-sub">
                      {fmtMoney(p.totalOwed, currency)} settled
                      {p.recentDate ? ` · ${shortDate(p.recentDate)}` : ""}
                    </div>
                  </div>
                  <div
                    style={{
                      display: "flex",
                      alignItems: "center",
                      gap: 4,
                      color: "var(--good)",
                      fontSize: 12,
                      fontWeight: 600,
                    }}
                  >
                    <Check size={13} /> Paid
                  </div>
                </div>
              ))}

              {owedOutstanding.length === 0 && owedSettled.length > 0 && (
                <div
                  className="muted"
                  style={{
                    textAlign: "center",
                    fontSize: 12,
                    padding: "8px 0 4px",
                  }}
                >
                  Everyone's paid up!
                </div>
              )}

              {hasMoreOwed && (
                <button
                  className="owed-view-all"
                  onClick={() => navigate("/owed")}
                >
                  View all {totalOwedPeopleCount} people{" "}
                  <ChevronRight size={14} />
                </button>
              )}
            </>
          )}
        </div>

        <div className="card">
          <h2>Brackets</h2>
          {brackets.length === 0 ? (
            <div className="empty">
              <div className="glyph">
                <Wallet size={30} strokeWidth={1.5} />
              </div>
              No brackets yet — add one in Settings.
            </div>
          ) : (
            brackets.map((b) => {
              const { target, actual } = bracketFigures(b);
              return (
                <div
                  key={b.id}
                  className="tx tx-link"
                  style={{
                    display: "flex",
                    alignItems: "center",
                    justifyContent: "space-between",
                    cursor: "pointer",
                  }}
                  onClick={() => navigate("/bracket/" + b.id)}
                >
                  <div className="tx-left">
                    <div className="tx-icon" style={iconBadgeStyle(b.color)}>
                      {b.icon}
                    </div>
                    <div className="tx-meta">
                      <div className="tx-cat">{b.name}</div>
                      <div className="tx-note">
                        {bracketSubtitle(b, target, actual)}
                      </div>
                    </div>
                  </div>
                  <ChevronRight
                    size={18}
                    style={{ color: "var(--ink-faint)", flexShrink: 0 }}
                  />
                </div>
              );
            })
          )}
          <button
            className="btn secondary"
            onClick={() => navigate("/settings")}
            style={{ marginTop: 8 }}
          >
            <Plus size={15} style={{ verticalAlign: -2, marginRight: 4 }} />
            Add bracket
          </button>
        </div>

        <div className="card">
          <h2>
            Other spend
            <span
              className="muted"
              style={{ fontFamily: "var(--mono)", fontSize: 11 }}
            >
              unbudgeted
            </span>
          </h2>
          {unbudgetedTx.length === 0 ? (
            <div className="empty">
              <div className="glyph">
                <Wallet size={30} strokeWidth={1.5} />
              </div>
              Nothing outside your budgeted categories this month.
            </div>
          ) : (
            <div
              className="tx tx-link"
              style={{
                display: "flex",
                justifyContent: "space-between",
                cursor: "pointer",
              }}
              onClick={() => navigate("/history")}
            >
              <div className="tx-meta">
                <div className="tx-cat">
                  {fmtMoney(unbudgetedSpent, currency)}
                </div>
                <div className="tx-note">
                  {unbudgetedTx.length} transaction
                  {unbudgetedTx.length === 1 ? "" : "s"} against zero-budget or
                  uncategorized categories
                </div>
              </div>
            </div>
          )}
        </div>

        {trackIncome && (
          <div
            className="card"
            style={{ display: "flex", gap: 10, alignItems: "flex-start" }}
          >
            <HelpCircle
              size={18}
              style={{ color: "var(--ink-faint)", flexShrink: 0, marginTop: 2 }}
            />
            <div className="muted" style={{ fontSize: 12.5, lineHeight: 1.5 }}>
              <b style={{ color: "var(--ink)" }}>Unallocated</b> = income −
              everything already spoken for: each bracket's cap or target (or
              what you've actually spent, if more) and your one-off purchases.
              It's your plan check: a positive number means you haven't given
              every rupee a job yet; negative means you've planned more than you
              earn. <b style={{ color: "var(--ink)" }}>Left right now</b> is{" "}
              {fmtMoney(actualLeftover, currency)}, the real
              money left after everything actually spent so far this month. It
              is only ever higher than Unallocated by budget you haven't used
              yet.
            </div>
          </div>
        )}
      </div>
    </>
  );
}
