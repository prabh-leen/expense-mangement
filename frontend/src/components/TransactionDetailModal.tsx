import { useEffect, useState } from "react";
import { Link } from "react-router-dom";
import {
  ArrowDownLeft,
  ArrowUpRight,
  Info,
  LoaderCircle,
  Trash2,
  UsersRound,
  X,
} from "lucide-react";
import { api } from "../lib/api";
import { formatDayLong, formatINR, TRANSACTION_TYPE_LABELS } from "../lib/format";
import type { Category, Transaction, TransactionType } from "../lib/types";
import { CategoryBadge } from "./CategoryBadge";
import { MerchantAvatar } from "./EmptyState";
import { Modal } from "./Modal";

interface TransactionDetailModalProps {
  transaction: Transaction | null;
  open: boolean;
  categories: Category[];
  onClose: () => void;
  onUpdated: (transaction: Transaction) => void;
  onDeleted: (transactionId: number) => void;
  onSplit?: (transaction: Transaction) => void;
}

function typeFor(category: Category | undefined, direction: Transaction["direction"]): TransactionType {
  if (!category) return "expense";
  if (category.kind === "income") return "income";
  if (category.kind === "transfer") return "transfer";
  return direction === "credit" ? "refund" : "expense";
}

const TYPE_STYLES: Record<TransactionType, string> = {
  expense: "bg-coral-soft text-[#a6432c]",
  income: "bg-[#e4f4ec] text-forest-600",
  refund: "bg-[#e4f4ec] text-forest-600",
  transfer: "bg-ink/[0.06] text-ink-soft",
};

export function TransactionDetailModal({
  transaction,
  open,
  categories,
  onClose,
  onUpdated,
  onDeleted,
  onSplit,
}: TransactionDetailModalProps) {
  const [categoryId, setCategoryId] = useState<number>(0);
  const [merchant, setMerchant] = useState("");
  const [isExcluded, setIsExcluded] = useState(false);
  const [remember, setRemember] = useState(false);
  const [saving, setSaving] = useState(false);
  const [deleting, setDeleting] = useState(false);
  const [confirmDelete, setConfirmDelete] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (!transaction || !open) return;
    setCategoryId(transaction.category.id);
    setMerchant(transaction.merchant);
    setIsExcluded(transaction.is_excluded);
    setRemember(false);
    setSaving(false);
    setDeleting(false);
    setConfirmDelete(false);
    setError(null);
  }, [transaction, open]);

  if (!transaction) return null;

  const selectedCategory = categories.find((category) => category.id === categoryId) ?? transaction.category;
  const effectiveType = typeFor(selectedCategory, transaction.direction);
  const isExpenseCategory = selectedCategory.kind === "expense";

  const categoryChanged = categoryId !== transaction.category.id;
  const merchantChanged = merchant.trim() !== transaction.merchant;
  const excludedChanged = isExcluded !== transaction.is_excluded;
  const isDirty = categoryChanged || merchantChanged || excludedChanged;
  const canRemember = isDirty && (categoryChanged || merchantChanged);

  const handleCategoryChange = (nextId: number) => {
    setCategoryId(nextId);
    const next = categories.find((category) => category.id === nextId);
    if (next) {
      setIsExcluded(next.kind === "transfer");
    }
    setError(null);
  };

  const handleSave = async () => {
    const trimmedMerchant = merchant.trim();
    if (!trimmedMerchant) {
      setError("Merchant name cannot be empty.");
      return;
    }
    setError(null);
    setSaving(true);
    try {
      const updated = await api.patch<Transaction>(`/transactions/${transaction.id}`, {
        category_id: selectedCategory.id,
        merchant: trimmedMerchant,
        is_excluded: isExpenseCategory ? isExcluded : selectedCategory.kind === "transfer",
        remember: remember && canRemember,
      });
      onUpdated(updated);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Could not save changes.");
    } finally {
      setSaving(false);
    }
  };

  const handleDelete = async () => {
    if (!confirmDelete) {
      setConfirmDelete(true);
      return;
    }
    setError(null);
    setDeleting(true);
    try {
      await api.delete(`/transactions/${transaction.id}`);
      onDeleted(transaction.id);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Could not delete the transaction.");
      setDeleting(false);
      setConfirmDelete(false);
    }
  };

  const busy = saving || deleting;
  const isDebit = transaction.direction === "debit";
  const signedAmount = `${isDebit ? "−" : "+"}${formatINR(transaction.amount_paise)}`;

  return (
    <Modal open={open} onClose={busy ? () => undefined : onClose} maxWidth="max-w-lg">
      <div className="flex items-start justify-between gap-4 px-6 pt-6 pb-4 sm:px-7 sm:pt-7">
        <div className="flex min-w-0 items-start gap-3.5">
          <MerchantAvatar name={transaction.merchant} color={transaction.category.color} size="lg" />
          <div className="min-w-0">
            <h2 className="truncate text-xl font-extrabold tracking-[-0.02em] text-ink">
              {transaction.merchant}
            </h2>
            <p className="mt-1 text-xs font-semibold text-muted">
              {formatDayLong(transaction.date)} · {transaction.account_name}
            </p>
            <div className="mt-2 flex flex-wrap gap-2">
              <CategoryBadge name={selectedCategory.name} color={selectedCategory.color} />
              {transaction.is_manual && (
                <span className="inline-flex items-center rounded-full bg-ink/[0.06] px-2.5 py-1 text-[11px] font-bold text-ink-soft">
                  Manual entry
                </span>
              )}
            </div>
          </div>
        </div>
        <button
          type="button"
          onClick={onClose}
          disabled={busy}
          className="grid h-9 w-9 shrink-0 place-items-center rounded-full bg-ink/5 text-ink-soft transition-colors hover:bg-ink/10 hover:text-ink disabled:opacity-40"
          aria-label="Close dialog"
        >
          <X size={17} />
        </button>
      </div>

      <div className="scroll-thin flex-1 space-y-5 overflow-y-auto px-6 pb-3 sm:px-7">
        <div className="flex items-center justify-between gap-4 rounded-2xl border border-line/70 bg-canvas/60 px-4 py-4">
          <div>
            <p className="eyebrow text-muted">Amount</p>
            <p
              className={`tnum mt-1 text-[28px] leading-none font-extrabold tracking-[-0.03em] ${
                isDebit ? "text-ink" : "text-forest-600"
              }`}
            >
              {signedAmount}
            </p>
          </div>
          <div className="flex flex-col items-end gap-2">
            <span className={`rounded-full px-3 py-1.5 text-[11px] font-extrabold ${TYPE_STYLES[effectiveType]}`}>
              {TRANSACTION_TYPE_LABELS[effectiveType]}
              {effectiveType === "expense" && isExcluded ? " · excluded" : ""}
            </span>
            <span className="flex items-center gap-1 text-[11px] font-semibold text-muted">
              {isDebit ? <ArrowUpRight size={13} /> : <ArrowDownLeft size={13} />}
              Money {isDebit ? "out" : "in"}
            </span>
          </div>
        </div>

        <div className="grid gap-4 sm:grid-cols-2">
          <div>
            <label htmlFor="detail-category" className="field-label">
              Category
            </label>
            <select
              id="detail-category"
              className="field appearance-none py-2.5 pr-8"
              value={categoryId}
              onChange={(event) => handleCategoryChange(Number(event.target.value))}
              disabled={busy}
            >
              {categories.map((category) => (
                <option key={category.id} value={category.id}>
                  {category.name}
                </option>
              ))}
            </select>
          </div>
          <div>
            <label htmlFor="detail-merchant" className="field-label">
              Merchant
            </label>
            <input
              id="detail-merchant"
              type="text"
              className="field py-2.5"
              value={merchant}
              onChange={(event) => setMerchant(event.target.value)}
              maxLength={160}
              disabled={busy}
              placeholder="Merchant name"
            />
          </div>
        </div>

        {isExpenseCategory ? (
          <button
            type="button"
            role="switch"
            aria-checked={isExcluded}
            onClick={() => setIsExcluded((current) => !current)}
            disabled={busy}
            className="flex w-full items-center justify-between gap-4 rounded-2xl border border-line/80 bg-white px-4 py-3.5 text-left transition-colors hover:border-ink/15"
          >
            <span>
              <span className="block text-sm font-bold text-ink">Leave out of spending</span>
              <span className="mt-0.5 block text-xs leading-relaxed text-muted">
                Useful for reimbursements or money that isn&apos;t really yours to spend.
              </span>
            </span>
            <span
              className={`relative h-6 w-11 shrink-0 rounded-full transition-colors ${
                isExcluded ? "bg-forest" : "bg-ink/15"
              }`}
              aria-hidden="true"
            >
              <span
                className={`absolute top-0.5 left-0.5 h-5 w-5 rounded-full bg-white shadow-sm transition-transform ${
                  isExcluded ? "translate-x-5" : "translate-x-0"
                }`}
              />
            </span>
          </button>
        ) : (
          <div className="flex items-start gap-2.5 rounded-2xl bg-ink/[0.035] px-4 py-3 text-xs leading-relaxed text-muted">
            <Info size={15} className="mt-0.5 shrink-0" />
            {selectedCategory.kind === "transfer"
              ? "Transfers between accounts and credit card payments stay out of your spending totals."
              : "Income is tracked separately and never added to your spending."}
          </div>
        )}

        {canRemember && (
          <label className="flex cursor-pointer items-start gap-3 rounded-2xl bg-forest-50 px-4 py-3.5">
            <input
              type="checkbox"
              checked={remember}
              onChange={(event) => setRemember(event.target.checked)}
              disabled={busy}
              className="mt-0.5 h-4 w-4 shrink-0 rounded border-line accent-[#143D2B]"
            />
            <span>
              <span className="block text-sm font-bold text-forest">
                Remember this for similar transactions
              </span>
              <span className="mt-0.5 block text-xs leading-relaxed text-forest-500">
                Future imports that mention &ldquo;{merchant.trim() || transaction.merchant}&rdquo; will
                use this merchant and category automatically.
              </span>
            </span>
          </label>
        )}

        {transaction.split && effectiveType === "expense" ? (
          <div className="rounded-2xl border border-[#d9d2f2] bg-[#f4f1fb] px-4 py-4">
            <div className="flex items-start gap-3">
              <span className="grid h-9 w-9 shrink-0 place-items-center rounded-xl bg-[#e6dff7] text-[#5b43a0]">
                <UsersRound size={17} />
              </span>
              <div className="min-w-0 flex-1">
                <p className="text-sm font-extrabold text-[#3d2d70]">This bill is split</p>
                <p className="mt-1 text-xs leading-relaxed text-[#60528a]">
                  You paid {formatINR(transaction.split.total_paise)}. Your share is{" "}
                  {formatINR(transaction.split.my_share_paise)} and friends owe{" "}
                  {formatINR(transaction.split.others_total_paise)}.
                </p>
                <Link
                  to="/splits"
                  onClick={onClose}
                  className="mt-2 inline-flex text-xs font-extrabold text-[#5b43a0] underline-offset-4 hover:underline"
                >
                  View split bills →
                </Link>
              </div>
            </div>
          </div>
        ) : (
          onSplit &&
          effectiveType === "expense" &&
          !transaction.is_excluded &&
          isDebit && (
            <div className="rounded-2xl border border-line/80 bg-white px-4 py-4">
              <div className="flex items-center justify-between gap-3">
                <div>
                  <p className="text-sm font-bold text-ink">Shared this expense?</p>
                  <p className="mt-0.5 text-xs leading-relaxed text-muted">
                    {isDirty
                      ? "Save your changes first, then split the bill."
                      : "Track who owes you without counting their share as your spending."}
                  </p>
                </div>
                <button
                  type="button"
                  onClick={() => onSplit(transaction)}
                  disabled={isDirty || busy}
                  className="btn-secondary shrink-0 px-4 py-2 text-xs"
                >
                  <UsersRound size={14} />
                  Split bill
                </button>
              </div>
            </div>
          )
        )}

        <div className="rounded-2xl bg-canvas/70 px-4 py-3">
          <p className="eyebrow text-muted">Bank narration</p>
          <p className="mt-1.5 text-[12px] leading-relaxed break-words text-ink-soft">
            {transaction.description_raw}
          </p>
        </div>

        {error && (
          <div
            role="alert"
            className="rounded-2xl border border-coral/20 bg-coral-soft px-4 py-3 text-sm font-semibold text-[#9f3d26]"
          >
            {error}
          </div>
        )}
      </div>

      <div className="mt-2 flex flex-wrap items-center justify-between gap-3 border-t border-line/70 px-6 py-4 sm:px-7">
        <button
          type="button"
          onClick={handleDelete}
          disabled={busy}
          className={`inline-flex items-center gap-1.5 rounded-full px-3 py-2 text-xs font-bold transition-colors disabled:opacity-50 ${
            confirmDelete
              ? "bg-coral-soft text-[#a6432c] hover:bg-[#fbdcd3]"
              : "text-coral hover:bg-coral-soft"
          }`}
        >
          {deleting ? <LoaderCircle size={14} className="animate-spin" /> : <Trash2 size={14} />}
          {deleting ? "Deleting…" : confirmDelete ? "Tap again to delete" : "Delete"}
        </button>

        <div className="flex items-center gap-2">
          {confirmDelete && (
            <button
              type="button"
              onClick={() => setConfirmDelete(false)}
              disabled={busy}
              className="btn-ghost px-3 py-2 text-xs"
            >
              Keep it
            </button>
          )}
          <button
            type="button"
            onClick={handleSave}
            disabled={!isDirty || busy}
            className="btn-primary px-5 py-2.5 text-[13px]"
          >
            {saving && <LoaderCircle size={15} className="animate-spin" />}
            {saving ? "Saving…" : "Save changes"}
          </button>
        </div>
      </div>
    </Modal>
  );
}
