import { useLiveQuery } from "dexie-react-hooks";
import { useNavigate, useParams } from "react-router-dom";
import { useGoBack } from "../lib/useGoBack";
import { db } from "../db/db";
import { fmtMoney, longDate, fmtDateTime, iconBadgeStyle, monthLabel, todayISO } from "../lib/format";
import { useUIStore } from "../store/useUIStore";
import { summarizeSplit } from "../lib/splitSummary";
import { ChevronLeft, ChevronRight, Pencil, Trash2, Repeat, Receipt } from "lucide-react";

export default function TransactionDetail({ currency }: { currency: string }) {
  const { id } = useParams();
  const txId = Number(id);
  const navigate = useNavigate();
  // Back goes to wherever the person came from (History, a bracket, Budget…).
  const goBack = useGoBack("/history");
  const showToast = useUIStore((s) => s.showToast);
  const showConfirm = useUIStore((s) => s.showConfirm);

  // useLiveQuery re-runs automatically if the transaction is edited or
  // deleted elsewhere while this page is open, instead of showing stale data.
  const t = useLiveQuery(() => db.transactions.get(txId), [txId]);
  const category = useLiveQuery(
    () => (t ? db.categories.get(t.categoryId) : undefined),
    [t?.categoryId],
  );
  const bracket = useLiveQuery(
    () => (category ? db.brackets.get(category.bracketId) : undefined),
    [category?.bracketId],
  );
  const shares = useLiveQuery(
    () => db.splitShares.where("transactionId").equals(txId).toArray(),
    [txId],
  );
  const recurring = useLiveQuery(
    () => (t?.recurringId ? db.recurring.get(t.recurringId) : undefined),
    [t?.recurringId],
  );

  async function handleDelete() {
    if (!t) return;
     const confirmed = await showConfirm({
       title: "Delete transaction?",
       message:
         t.date.slice(0, 7) < todayISO().slice(0, 7)
           ? `This can't be undone, and it changes ${monthLabel(t.date.slice(0, 7))}'s totals.`
           : "This can't be undone.",
       confirmLabel: "Delete",
       cancelLabel: "Keep it",
       danger: true,
     });
     if (!confirmed) return;
    const shareIds = (
      await db.splitShares.where("transactionId").equals(t.id!).toArray()
    ).map((s) => s.id!);
    await db.transaction("rw", db.transactions, db.splitShares, async () => {
      if (shareIds.length) await db.splitShares.bulkDelete(shareIds);
      await db.transactions.delete(t.id!);
    });
    showToast("Transaction deleted.");
    goBack();
  }

  // t === undefined while the query is still loading; null (via .get()
  // resolving to undefined for a missing id) means it genuinely doesn't
  // exist — e.g. already deleted, or a stale/invalid link.
  if (t === undefined) {
    return (
      <>
        <header className="topbar">
          <div className="eyebrow">Transaction</div>
          <h1>Loading…</h1>
        </header>
        <div className="content">
          <div className="skeleton" style={{ height: 96, marginBottom: 16 }} />
          <div className="skeleton" style={{ height: 220 }} />
        </div>
      </>
    );
  }

  if (!t || !t.id) {
    return (
      <>
        <header
          className="topbar"
          style={{ display: "flex", alignItems: "center", gap: 12 }}
        >
          <button
            className="icon-btn"
            aria-label="Back"
            onClick={goBack}
          >
            <ChevronLeft size={20} />
          </button>
          <div>
            <div className="eyebrow">Transaction</div>
            <h1 style={{ fontSize: 20 }}>Not found</h1>
          </div>
        </header>
        <div className="content">
          <div className="card">
            <div className="empty">
              <div className="glyph">
                <Receipt size={30} strokeWidth={1.5} />
              </div>
              This transaction no longer exists — it may have been deleted.
            </div>
            <button
              className="btn secondary"
              onClick={goBack}
            >
              Back to history
            </button>
          </div>
        </div>
      </>
    );
  }

  const isIncome = t.type === "income";
  const isSavings = !isIncome && bracket?.kind === "allocation";
  const isOneOff = !isIncome && bracket?.kind === "one_off";
  const split = summarizeSplit(t, shares);

  return (
    <>
      <header
        className="topbar"
        style={{
          display: "flex",
          alignItems: "center",
          justifyContent: "space-between",
        }}
      >
        <div style={{ display: "flex", alignItems: "center", gap: 12 }}>
          <button
            className="icon-btn"
            aria-label="Back"
            onClick={goBack}
          >
            <ChevronLeft size={20} />
          </button>
          <div>
            <div className="eyebrow">Transaction</div>
            <h1 style={{ fontSize: 20 }}>
              {isIncome ? "Income" : isSavings ? "Savings" : isOneOff ? "One-off" : "Expense"} details
            </h1>
          </div>
        </div>
        <button
          className="icon-btn"
          aria-label="Edit transaction"
          onClick={() => navigate(`/add?edit=${t.id}`)}
        >
          <Pencil size={18} />
        </button>
      </header>

      <div className="content">
        <div className="card" style={{ textAlign: "center" }}>
          <div
            className="tx-icon"
            style={{
              width: 56,
              height: 56,
              borderRadius: 17,
              fontSize: 24,
              margin: "0 auto 14px",
              ...iconBadgeStyle(category?.color),
            }}
          >
            {category?.icon || "＊"}
          </div>
          <div className={"detail-amount" + (isIncome ? " income" : "")}>
            {isIncome ? "+" : "−"}
            {fmtMoney(t.amount, currency)}
          </div>
          {split && (
            <div className="detail-paid" data-testid="detail-paid">
              You paid {fmtMoney(split.paid, currency)} · your share {fmtMoney(split.myShare, currency)}
            </div>
          )}
          <div className="detail-category">
            {isOneOff && t.merchant ? t.merchant : category?.name || "Uncategorized"}
          </div>
        </div>

        {split && (
          <div className="card" data-testid="split-card">
            <h2>Split</h2>
            {split.people.map((p) => {
              const pct = p.owed > 0 ? Math.min(100, Math.round((p.settled / p.owed) * 100)) : 100;
              return (
                <div className="split-person" key={p.personName}>
                  <div className="split-person-head">
                    <span className="split-person-name">{p.personName}</span>
                    <span
                      className={
                        "tx-split-chip " +
                        (p.status === "settled" ? "split-badge-settled" : "split-badge-due")
                      }
                    >
                      {p.status === "settled" ? "Settled" : p.status === "partial" ? "Partial" : "Owed"}
                    </span>
                  </div>
                  <div
                    className="split-bar"
                    role="progressbar"
                    aria-label={`${p.personName} repaid`}
                    aria-valuemin={0}
                    aria-valuemax={100}
                    aria-valuenow={pct}
                  >
                    <div className="split-bar-fill" style={{ width: `${pct}%` }} />
                  </div>
                  <div className="split-person-meta">
                    <span>
                      Owed {fmtMoney(p.owed, currency)} · received {fmtMoney(p.settled, currency)}
                    </span>
                    <span>{fmtMoney(p.left, currency)} left</span>
                  </div>
                </div>
              );
            })}
            <button className="split-link" onClick={() => navigate("/owed")}>
              View in Owed to you <ChevronRight size={14} />
            </button>
          </div>
        )}

        <div className="card">
          <h2>Details</h2>
          <div className="detail-row">
            <span className="detail-label">Date: </span>
            <span className="detail-value">{longDate(t.date)}</span>
          </div>
          {t.merchant && (
            <div className="detail-row">
              <span className="detail-label">{isOneOff ? "Item" : "Merchant"}</span>
              <span className="detail-value">{t.merchant}</span>
            </div>
          )}
          {t.paymentMethod && (
            <div className="detail-row">
              <span className="detail-label">Payment method: </span>
              <span className="detail-value">{t.paymentMethod}</span>
            </div>
          )}
          {split && (
            <div className="detail-row">
              <span className="detail-label">Total paid: </span>
              <span className="detail-value">{fmtMoney(split.paid, currency)}</span>
            </div>
          )}
          {t.note && (
            <div className="detail-row">
              <span className="detail-label">Note: </span>
              <span className="detail-value">{t.note}</span>
            </div>
          )}
          <div className="detail-row">
            <span className="detail-label">Logged: </span>
            <span className="detail-value">{fmtDateTime(t.createdAt)}</span>
          </div>
        </div>

        {recurring && (
          <div className="card">
            <h2>
              <span
                style={{ display: "inline-flex", alignItems: "center", gap: 7 }}
              >
                <Repeat size={15} /> Recurring:
              </span>
            </h2>
            <div className="muted">
              Auto-posted from "{recurring.name}" — {recurring.frequency}
              {recurring.paused ? " · paused" : ""}.
            </div>
          </div>
        )}

        <button
          className="btn secondary"
          onClick={() => navigate(`/add?edit=${t.id}`)}
        >
          Edit transaction
        </button>
        <button className="btn danger" onClick={handleDelete}>
          <span
            style={{
              display: "inline-flex",
              alignItems: "center",
              gap: 6,
              justifyContent: "center",
            }}
          >
            <Trash2 size={15} /> Delete transaction
          </span>
        </button>
      </div>
    </>
  );
}
