import { useCallback, useEffect, useMemo, useState } from "react";
import {
  AlertCircle,
  Check,
  HandCoins,
  LoaderCircle,
  Pencil,
  Plus,
  ReceiptText,
  RefreshCw,
  Trash2,
  UsersRound,
} from "lucide-react";
import { EmptyState, MerchantAvatar } from "../components/EmptyState";
import { SettlementModal } from "../components/SettlementModal";
import { SplitDialog, type SplitTarget } from "../components/SplitDialog";
import { SplitPickerDialog } from "../components/SplitPickerDialog";
import { useToast } from "../context/ToastContext";
import { api } from "../lib/api";
import {
  avatarColors,
  formatDate,
  formatINR,
  initials,
  pluralize,
} from "../lib/format";
import type { Balances, Settlement, Split, Transaction } from "../lib/types";

export function SplitsPage() {
  const { push } = useToast();
  const [balances, setBalances] = useState<Balances | null>(null);
  const [splits, setSplits] = useState<Split[] | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [refreshTick, setRefreshTick] = useState(0);

  const [pickerOpen, setPickerOpen] = useState(false);
  const [splitTarget, setSplitTarget] = useState<SplitTarget | null>(null);
  const [settleOpen, setSettleOpen] = useState(false);
  const [settlePerson, setSettlePerson] = useState<string | undefined>(undefined);
  const [confirmSettlementId, setConfirmSettlementId] = useState<number | null>(null);
  const [deletingSettlementId, setDeletingSettlementId] = useState<number | null>(null);

  const refresh = useCallback(() => setRefreshTick((tick) => tick + 1), []);

  useEffect(() => {
    const controller = new AbortController();
    setLoading(true);
    setError(null);
    Promise.all([
      api.get<Balances>("/splits/balances", controller.signal),
      api.get<Split[]>("/splits", controller.signal),
    ])
      .then(([balanceData, splitData]) => {
        if (controller.signal.aborted) return;
        setBalances(balanceData);
        setSplits(splitData);
      })
      .catch((err) => {
        if ((err as Error).name === "AbortError") return;
        setError(err instanceof Error ? err.message : "Could not load your split bills.");
      })
      .finally(() => {
        if (!controller.signal.aborted) setLoading(false);
      });
    return () => controller.abort();
  }, [refreshTick]);

  const payablePeople = useMemo(
    () => (balances?.people ?? []).filter((person) => person.balance_paise > 0),
    [balances],
  );
  const activePeopleCount = payablePeople.length;
  const totalShared = useMemo(
    () => (splits ?? []).reduce((sum, split) => sum + split.total_paise, 0),
    [splits],
  );

  const openSettlement = (person?: string) => {
    setSettlePerson(person);
    setSettleOpen(true);
  };

  const handlePick = (txn: Transaction) => {
    setPickerOpen(false);
    setSplitTarget({
      transactionId: txn.id,
      merchant: txn.merchant,
      amountPaise: txn.amount_paise,
      date: txn.date,
    });
  };

  const handleEdit = (split: Split) => {
    setSplitTarget({
      transactionId: split.transaction_id,
      splitId: split.id,
      merchant: split.merchant,
      amountPaise: split.total_paise,
      date: split.transaction_date,
      note: split.note,
      friendShares: split.shares
        .filter((share) => !share.is_me)
        .map((share) => ({ member_name: share.member_name, share_paise: share.share_paise })),
    });
  };

  const handleSplitSaved = () => {
    const wasEdit = Boolean(splitTarget?.splitId);
    setSplitTarget(null);
    push(wasEdit ? "Split updated." : "Bill split. Only your share counts as spending.", "success");
    refresh();
  };

  const handleSplitDeleted = () => {
    setSplitTarget(null);
    push("Split removed. The full expense now counts as yours.", "info");
    refresh();
  };

  const handleSettlementSaved = (settlement: Settlement) => {
    setSettleOpen(false);
    push(`Payment of ${formatINR(settlement.amount_paise)} from ${settlement.person_name} recorded.`, "success");
    refresh();
  };

  const handleDeleteSettlement = async (settlementId: number) => {
    if (confirmSettlementId !== settlementId) {
      setConfirmSettlementId(settlementId);
      return;
    }
    setDeletingSettlementId(settlementId);
    try {
      await api.delete(`/splits/settlements/${settlementId}`);
      setConfirmSettlementId(null);
      push("Payment removed. The balance has been restored.", "info");
      refresh();
    } catch (err) {
      push(err instanceof Error ? err.message : "Could not remove the payment.", "error");
    } finally {
      setDeletingSettlementId(null);
    }
  };

  // -----------------------------------------------------------------------
  // Loading
  // -----------------------------------------------------------------------
  if (loading && !balances && !splits) {
    return (
      <div>
        <div className="skeleton h-4 w-24 rounded-full" />
        <div className="skeleton mt-3 h-9 w-96 max-w-full rounded-xl" />
        <div className="skeleton mt-3 h-4 w-[440px] max-w-full rounded-full" />
        <div className="mt-6 grid gap-5 lg:grid-cols-12">
          <div className="skeleton h-[300px] rounded-3xl lg:col-span-5" />
          <div className="skeleton h-[300px] rounded-3xl lg:col-span-7" />
        </div>
        <div className="mt-8 grid gap-5 md:grid-cols-2">
          <div className="skeleton h-[300px] rounded-3xl" />
          <div className="skeleton h-[300px] rounded-3xl" />
        </div>
      </div>
    );
  }

  if (error && !balances && !splits) {
    return (
      <div className="card flex flex-col items-center px-6 py-14 text-center">
        <div className="grid h-14 w-14 place-items-center rounded-2xl bg-coral-soft text-coral">
          <AlertCircle size={26} />
        </div>
        <h2 className="mt-4 text-lg font-extrabold tracking-tight">Couldn&apos;t load split bills</h2>
        <p className="mt-1.5 max-w-md text-sm leading-relaxed text-muted">{error}</p>
        <button type="button" onClick={refresh} className="btn-primary mt-5">
          <RefreshCw size={15} />
          Try again
        </button>
      </div>
    );
  }

  const outstanding = balances?.total_outstanding_paise ?? 0;
  const settlements = balances?.settlements ?? [];

  return (
    <div>
      <div className="animate-fade-up flex flex-col gap-4 sm:flex-row sm:items-end sm:justify-between">
        <div>
          <p className="eyebrow text-forest-500">Split bills</p>
          <h1 className="mt-2 text-[30px] leading-[1.05] font-extrabold tracking-[-0.04em] text-ink sm:text-[38px]">
            Share the bill, <span className="font-serif font-medium italic">keep the friendship.</span>
          </h1>
          <p className="mt-2 max-w-2xl text-sm leading-relaxed text-muted">
            Track who owes what for the dinners, trips and tickets you paid for. Paisa counts only
            your share as spending, and payments back never look like income.
          </p>
        </div>
        <button
          type="button"
          onClick={() => setPickerOpen(true)}
          className="btn-primary shrink-0 self-start sm:self-auto"
        >
          <Plus size={17} />
          New split
        </button>
      </div>

      {error && (
        <div className="mt-5 flex flex-col items-start justify-between gap-3 rounded-2xl border border-coral/20 bg-coral-soft px-4 py-3 text-sm font-semibold text-[#9f3d26] sm:flex-row sm:items-center">
          <span>{error}</span>
          <button
            type="button"
            onClick={refresh}
            className="shrink-0 rounded-full bg-white/70 px-3.5 py-1.5 text-xs font-extrabold"
          >
            Retry
          </button>
        </div>
      )}

      {/* Balance overview */}
      <div className="mt-6 grid gap-5 lg:grid-cols-12">
        <section className="animate-fade-up relative overflow-hidden rounded-3xl bg-forest p-6 text-white shadow-card sm:p-7 lg:col-span-5">
          <div
            className="pointer-events-none absolute -top-16 -right-16 h-56 w-56 rounded-full bg-[#2e7b5d] opacity-55 blur-3xl"
            aria-hidden="true"
          />
          <div className="dot-grid pointer-events-none absolute inset-x-0 bottom-0 h-40 opacity-25" aria-hidden="true" />

          <div className="relative flex items-center justify-between">
            <span className="eyebrow text-white/50">Owed to you</span>
            <span className="grid h-10 w-10 place-items-center rounded-2xl bg-white/10 text-moss">
              <UsersRound size={19} />
            </span>
          </div>

          <p className="tnum relative mt-6 text-[42px] leading-none font-extrabold tracking-[-0.045em] sm:text-[48px]">
            {formatINR(outstanding)}
          </p>
          <p className="relative mt-3 max-w-xs text-sm leading-relaxed text-white/60">
            {splits && splits.length > 0
              ? outstanding > 0
                ? `${pluralize(activePeopleCount, "person", "people")} ${activePeopleCount === 1 ? "still owes" : "still owe"} you across ${pluralize(splits.length, "shared bill")}.`
                : "Everything's settled up. Nicely handled."
              : "No shared bills yet. Split your first expense and it will show up here."}
          </p>

          <div className="relative mt-6 grid grid-cols-3 gap-2.5">
            <div className="rounded-2xl bg-white/[0.07] px-3 py-3">
              <p className="text-[10px] font-extrabold tracking-[0.12em] text-white/45 uppercase">Your share</p>
              <p className="tnum mt-1.5 text-sm font-extrabold sm:text-base">
                {formatINR(balances?.total_my_share_paise ?? 0)}
              </p>
            </div>
            <div className="rounded-2xl bg-white/[0.07] px-3 py-3">
              <p className="text-[10px] font-extrabold tracking-[0.12em] text-white/45 uppercase">Friends&apos; share</p>
              <p className="tnum mt-1.5 text-sm font-extrabold sm:text-base">
                {formatINR(balances?.total_others_share_paise ?? 0)}
              </p>
            </div>
            <div className="rounded-2xl bg-white/[0.07] px-3 py-3">
              <p className="text-[10px] font-extrabold tracking-[0.12em] text-white/45 uppercase">Settled</p>
              <p className="tnum mt-1.5 text-sm font-extrabold sm:text-base">
                {formatINR(balances?.total_settled_paise ?? 0)}
              </p>
            </div>
          </div>

          {payablePeople.length > 0 && (
            <button
              type="button"
              onClick={() => openSettlement()}
              className="btn-moss relative mt-6 w-full py-3"
            >
              <HandCoins size={16} />
              Record a payment
            </button>
          )}
        </section>

        <section className="card animate-fade-up p-5 sm:p-6 lg:col-span-7" style={{ animationDelay: "60ms" }}>
          <div className="flex items-start justify-between gap-3">
            <div>
              <h2 className="text-lg font-extrabold tracking-[-0.02em] text-ink">Who owes what</h2>
              <p className="mt-0.5 text-xs text-muted">
                Balances update as friends pay you back.
              </p>
            </div>
            <span className="hidden shrink-0 rounded-full bg-ink/[0.05] px-3 py-1.5 text-[11px] font-bold text-ink-soft sm:inline-flex">
              {pluralize(balances?.people.length ?? 0, "person", "people")}
            </span>
          </div>

          {!balances || balances.people.length === 0 ? (
            <EmptyState
              compact
              icon={<HandCoins size={24} />}
              title="No balances yet"
              description="Split a bill and your friends' balances will appear here, with a running total of what's been paid back."
            />
          ) : (
            <div className="scroll-thin mt-3 max-h-[286px] overflow-y-auto pr-1">
              {balances.people.map((person) => {
                const colors = avatarColors(person.person_name);
                const settledPct =
                  person.owed_paise > 0
                    ? Math.min(100, Math.round((person.settled_paise / person.owed_paise) * 100))
                    : 100;
                const isSettled = person.balance_paise === 0;
                const isOverpaid = person.balance_paise < 0;
                return (
                  <div
                    key={person.person_name}
                    className="flex items-center gap-3 border-b border-line/60 py-3 first:pt-1 last:border-0 last:pb-0"
                  >
                    <span
                      className="grid h-10 w-10 shrink-0 place-items-center rounded-full text-xs font-extrabold"
                      style={{ backgroundColor: colors.bg, color: colors.fg }}
                    >
                      {initials(person.person_name)}
                    </span>
                    <div className="min-w-0 flex-1">
                      <div className="flex flex-wrap items-baseline justify-between gap-x-3 gap-y-0.5">
                        <span className="truncate text-sm font-bold text-ink">{person.person_name}</span>
                        <span className="tnum text-sm font-extrabold text-ink">
                          {isOverpaid
                            ? `Overpaid ${formatINR(-person.balance_paise)}`
                            : formatINR(person.balance_paise)}
                        </span>
                      </div>
                      <div className="mt-1.5 flex items-center gap-2">
                        <div className="h-1.5 flex-1 overflow-hidden rounded-full bg-ink/[0.055]">
                          <div
                            className="h-full rounded-full"
                            style={{
                              width: `${settledPct}%`,
                              backgroundColor: isSettled ? "#22A06B" : isOverpaid ? "#EE6A4B" : "#1B5A40",
                            }}
                          />
                        </div>
                        <span className="shrink-0 text-[11px] font-semibold text-muted">
                          {isOverpaid
                            ? `Paid ${formatINR(person.settled_paise)} of ${formatINR(person.owed_paise)}`
                            : isSettled
                              ? "Settled up"
                              : `${formatINR(person.settled_paise)} of ${formatINR(person.owed_paise)} paid`}
                        </span>
                      </div>
                    </div>
                    {person.balance_paise > 0 ? (
                      <button
                        type="button"
                        onClick={() => openSettlement(person.person_name)}
                        className="btn-secondary shrink-0 px-3.5 py-2 text-[11px]"
                      >
                        Record
                      </button>
                    ) : (
                      <span
                        className={`inline-flex shrink-0 items-center gap-1 rounded-full px-2.5 py-1.5 text-[11px] font-extrabold ${
                          isOverpaid ? "bg-coral-soft text-[#a6432c]" : "bg-[#e4f4ec] text-forest-600"
                        }`}
                      >
                        {!isOverpaid && <Check size={12} />}
                        {isOverpaid ? "Overpaid" : "Settled"}
                      </span>
                    )}
                  </div>
                );
              })}
            </div>
          )}
        </section>
      </div>

      {/* Shared bills */}
      <section className="mt-9">
        <div className="flex flex-col gap-1 sm:flex-row sm:items-end sm:justify-between">
          <div>
            <h2 className="text-xl font-extrabold tracking-[-0.025em] text-ink">Shared bills</h2>
            <p className="mt-1 text-xs font-semibold text-muted">
              {splits && splits.length > 0
                ? `${pluralize(splits.length, "bill")} · ${formatINR(totalShared)} in total, ${formatINR(balances?.total_my_share_paise ?? 0)} yours`
                : "Bills you've split with friends."}
            </p>
          </div>
        </div>

        {splits === null ? (
          <div className="mt-4 grid gap-5 md:grid-cols-2">
            <div className="skeleton h-[300px] rounded-3xl" />
            <div className="skeleton h-[300px] rounded-3xl" />
          </div>
        ) : splits.length === 0 ? (
          <div className="card mt-4">
            <EmptyState
              icon={<ReceiptText size={24} />}
              title="No shared bills yet"
              description="Paid for dinner or booked a trip for the group? Pick the expense and split it in seconds. Only your share will count as spending."
              action={
                <button type="button" onClick={() => setPickerOpen(true)} className="btn-primary px-5 py-2.5 text-xs">
                  <Plus size={15} />
                  Split your first bill
                </button>
              }
            />
          </div>
        ) : (
          <div className={`mt-4 grid gap-5 transition-opacity md:grid-cols-2 ${loading ? "opacity-60" : "opacity-100"}`}>
            {splits.map((split) => (
              <article
                key={split.id}
                className="card animate-fade-up flex flex-col p-5 transition-shadow duration-200 hover:shadow-float sm:p-6"
              >
                <div className="flex items-start justify-between gap-3">
                  <div className="flex min-w-0 items-start gap-3">
                    <MerchantAvatar name={split.merchant} color={split.category_color} size="lg" />
                    <div className="min-w-0">
                      <h3 className="truncate text-base font-extrabold tracking-[-0.015em] text-ink">
                        {split.merchant}
                      </h3>
                      <p className="mt-1 text-xs font-semibold text-muted">
                        {formatDate(split.transaction_date)} · {split.category_name}
                      </p>
                    </div>
                  </div>
                  <button
                    type="button"
                    onClick={() => handleEdit(split)}
                    className="grid h-9 w-9 shrink-0 place-items-center rounded-full bg-ink/[0.045] text-ink-soft transition-colors hover:bg-forest-50 hover:text-forest"
                    aria-label={`Edit split for ${split.merchant}`}
                    title="Edit split"
                  >
                    <Pencil size={15} />
                  </button>
                </div>

                {split.note && (
                  <p className="mt-3.5 self-start rounded-xl bg-canvas/70 px-3 py-2 text-xs leading-relaxed font-semibold text-ink-soft">
                    {split.note}
                  </p>
                )}

                <div className="mt-4 flex items-end justify-between gap-4">
                  <div>
                    <p className="eyebrow text-muted">Total bill</p>
                    <p className="tnum mt-1.5 text-[26px] leading-none font-extrabold tracking-[-0.035em] text-ink">
                      {formatINR(split.total_paise)}
                    </p>
                  </div>
                  <div className="text-right">
                    <p className="eyebrow text-muted">Friends owe</p>
                    <p className="tnum mt-1.5 text-lg leading-none font-extrabold tracking-[-0.02em] text-forest">
                      {formatINR(split.others_total_paise)}
                    </p>
                  </div>
                </div>

                <div className="mt-4 space-y-1 rounded-2xl bg-canvas/55 p-2.5">
                  {split.shares.map((share) => {
                    const personLabel = share.is_me ? "You" : share.member_name;
                    const colors = share.is_me
                      ? { bg: "#E4F1EB", fg: "#143D2B" }
                      : avatarColors(share.member_name);
                    return (
                      <div
                        key={share.id}
                        className="flex items-center justify-between gap-3 rounded-xl px-2 py-1.5"
                      >
                        <span className="flex min-w-0 items-center gap-2">
                          <span
                            className="grid h-6 w-6 shrink-0 place-items-center rounded-full text-[9px] font-extrabold"
                            style={{ backgroundColor: colors.bg, color: colors.fg }}
                          >
                            {initials(personLabel)}
                          </span>
                          <span
                            className={`truncate text-xs font-bold ${
                              share.is_me ? "text-forest" : "text-ink-soft"
                            }`}
                          >
                            {personLabel}
                          </span>
                          {share.is_me && (
                            <span className="shrink-0 rounded-full bg-forest-50 px-1.5 py-0.5 text-[9px] font-extrabold tracking-wide text-forest uppercase">
                              your share
                            </span>
                          )}
                        </span>
                        <span className="tnum shrink-0 text-xs font-extrabold text-ink">
                          {formatINR(share.share_paise)}
                        </span>
                      </div>
                    );
                  })}
                </div>
              </article>
            ))}
          </div>
        )}
      </section>

      {/* Settlements */}
      <section className="mt-9">
        <div>
          <h2 className="text-xl font-extrabold tracking-[-0.025em] text-ink">Payments back</h2>
          <p className="mt-1 text-xs font-semibold text-muted">
            Money friends have already paid you. These never count as income or spending.
          </p>
        </div>

        <div className="card mt-4 overflow-hidden">
          {settlements.length === 0 ? (
            <EmptyState
              compact
              icon={<HandCoins size={24} />}
              title="No payments recorded yet"
              description="When a friend settles up, record it with “Record a payment” so their balance stays accurate."
            />
          ) : (
            <div>
              {settlements.map((settlement) => {
                const colors = avatarColors(settlement.person_name);
                const confirming = confirmSettlementId === settlement.id;
                const deleting = deletingSettlementId === settlement.id;
                return (
                  <div
                    key={settlement.id}
                    className="flex items-center gap-3 border-b border-line/60 px-4 py-3.5 last:border-0 sm:px-6"
                  >
                    <span
                      className="grid h-10 w-10 shrink-0 place-items-center rounded-full text-xs font-extrabold"
                      style={{ backgroundColor: colors.bg, color: colors.fg }}
                    >
                      {initials(settlement.person_name)}
                    </span>
                    <div className="min-w-0 flex-1">
                      <p className="truncate text-sm font-bold text-ink">
                        {settlement.person_name}{" "}
                        <span className="font-semibold text-ink-soft">paid you back</span>
                      </p>
                      <p className="mt-0.5 truncate text-[11px] font-semibold text-muted">
                        {formatDate(settlement.date)}
                        {settlement.note ? ` · ${settlement.note}` : ""}
                      </p>
                    </div>
                    <span className="tnum shrink-0 text-sm font-extrabold text-forest-600">
                      +{formatINR(settlement.amount_paise)}
                    </span>
                    <button
                      type="button"
                      onClick={() => void handleDeleteSettlement(settlement.id)}
                      disabled={deleting}
                      aria-label={
                        confirming
                          ? `Confirm removing payment from ${settlement.person_name}`
                          : `Remove payment from ${settlement.person_name}`
                      }
                      className={`inline-flex shrink-0 items-center gap-1 rounded-full px-2.5 py-1.5 text-[11px] font-extrabold transition-colors disabled:opacity-50 ${
                        confirming
                          ? "bg-coral-soft text-[#a6432c] hover:bg-[#fbdcd3]"
                          : "text-muted hover:bg-coral-soft hover:text-coral"
                      }`}
                    >
                      {deleting ? (
                        <LoaderCircle size={14} className="animate-spin" />
                      ) : (
                        <Trash2 size={14} />
                      )}
                      {confirming && <span>{deleting ? "Removing…" : "Confirm"}</span>}
                    </button>
                  </div>
                );
              })}
            </div>
          )}
        </div>
      </section>

      <SplitPickerDialog open={pickerOpen} onClose={() => setPickerOpen(false)} onPick={handlePick} />

      <SplitDialog
        open={Boolean(splitTarget)}
        target={splitTarget}
        onClose={() => setSplitTarget(null)}
        onSaved={handleSplitSaved}
        onDeleted={handleSplitDeleted}
      />

      <SettlementModal
        open={settleOpen}
        onClose={() => setSettleOpen(false)}
        people={balances?.people ?? []}
        initialPerson={settlePerson}
        onSaved={handleSettlementSaved}
      />
    </div>
  );
}
