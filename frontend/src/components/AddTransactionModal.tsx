import { useEffect, useState, type FormEvent } from "react";
import { ArrowDownLeft, ArrowUpRight, Info, LoaderCircle, Plus } from "lucide-react";
import { api } from "../lib/api";
import { currentMonthKey, rupeesToPaise, todayISO } from "../lib/format";
import type { Category, Direction, Transaction } from "../lib/types";
import { Modal, ModalHeader } from "./Modal";

interface AddTransactionModalProps {
  open: boolean;
  onClose: () => void;
  categories: Category[];
  defaultMonth?: string;
  onCreated: (transaction: Transaction) => void;
}

function defaultDateForMonth(month?: string): string {
  const target = month || currentMonthKey();
  if (target === currentMonthKey()) return todayISO();
  const [year, monthNumber] = target.split("-").map(Number);
  const lastDay = new Date(year, monthNumber, 0).getDate();
  return `${target}-${String(Math.min(15, lastDay)).padStart(2, "0")}`;
}

export function AddTransactionModal({
  open,
  onClose,
  categories,
  defaultMonth,
  onCreated,
}: AddTransactionModalProps) {
  const [date, setDate] = useState(todayISO());
  const [description, setDescription] = useState("");
  const [merchant, setMerchant] = useState("");
  const [amount, setAmount] = useState("");
  const [direction, setDirection] = useState<Direction>("debit");
  const [categoryId, setCategoryId] = useState<number>(0);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (!open) return;
    setDate(defaultDateForMonth(defaultMonth));
    setDescription("");
    setMerchant("");
    setAmount("");
    setDirection("debit");
    const fallback =
      categories.find((category) => category.name === "Food & Dining") ??
      categories.find((category) => category.kind === "expense") ??
      categories[0];
    setCategoryId(fallback?.id ?? 0);
    setSaving(false);
    setError(null);
  }, [open, defaultMonth, categories]);

  const selectedCategory = categories.find((category) => category.id === categoryId);
  const effectiveType = !selectedCategory
    ? "expense"
    : selectedCategory.kind === "income"
      ? "income"
      : selectedCategory.kind === "transfer"
        ? "transfer"
        : direction === "credit"
          ? "refund"
          : "expense";

  const handleSubmit = async (event: FormEvent) => {
    event.preventDefault();
    setError(null);
    if (description.trim().length < 2) {
      setError("Add a short description so you can recognise this later.");
      return;
    }
    if (!date) {
      setError("Choose a date.");
      return;
    }
    const amountPaise = rupeesToPaise(amount);
    if (amountPaise === null) {
      setError("Enter a valid amount greater than zero (up to 2 decimal places).");
      return;
    }
    if (!selectedCategory) {
      setError("Choose a category.");
      return;
    }

    setSaving(true);
    try {
      const created = await api.post<Transaction>("/transactions", {
        date,
        description: description.trim(),
        merchant: merchant.trim() || null,
        amount_paise: amountPaise,
        direction,
        category_id: selectedCategory.id,
      });
      onCreated(created);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Could not add the transaction.");
    } finally {
      setSaving(false);
    }
  };

  return (
    <Modal open={open} onClose={saving ? () => undefined : onClose} maxWidth="max-w-lg">
      <ModalHeader
        icon={<Plus size={20} />}
        title="Add a transaction"
        subtitle="Paid in cash? Add it manually so your month stays complete."
        onClose={onClose}
      />

      <form onSubmit={handleSubmit} className="flex min-h-0 flex-1 flex-col">
        <div className="scroll-thin flex-1 space-y-4 overflow-y-auto px-6 pb-5 sm:px-7">
          <div>
            <span className="field-label">Money</span>
            <div className="grid grid-cols-2 gap-2 rounded-2xl bg-ink/[0.045] p-1">
              <button
                type="button"
                onClick={() => setDirection("debit")}
                className={`inline-flex items-center justify-center gap-2 rounded-xl py-2.5 text-sm font-bold transition-all ${
                  direction === "debit"
                    ? "bg-paper text-ink shadow-sm"
                    : "text-muted hover:text-ink"
                }`}
              >
                <ArrowUpRight size={15} />
                Money out
              </button>
              <button
                type="button"
                onClick={() => setDirection("credit")}
                className={`inline-flex items-center justify-center gap-2 rounded-xl py-2.5 text-sm font-bold transition-all ${
                  direction === "credit"
                    ? "bg-paper text-ink shadow-sm"
                    : "text-muted hover:text-ink"
                }`}
              >
                <ArrowDownLeft size={15} />
                Money in
              </button>
            </div>
          </div>

          <div className="grid gap-4 sm:grid-cols-2">
            <div>
              <label htmlFor="add-amount" className="field-label">
                Amount
              </label>
              <div className="relative">
                <span className="pointer-events-none absolute top-1/2 left-4 -translate-y-1/2 text-base font-extrabold text-ink-soft">
                  ₹
                </span>
                <input
                  id="add-amount"
                  type="text"
                  inputMode="decimal"
                  className="field tnum py-2.5 pr-4 pl-9 text-base font-extrabold"
                  placeholder="0"
                  value={amount}
                  onChange={(event) => setAmount(event.target.value)}
                  autoFocus
                />
              </div>
            </div>
            <div>
              <label htmlFor="add-date" className="field-label">
                Date
              </label>
              <input
                id="add-date"
                type="date"
                className="field py-2.5"
                value={date}
                onChange={(event) => setDate(event.target.value)}
              />
            </div>
          </div>

          <div>
            <label htmlFor="add-description" className="field-label">
              Description
            </label>
            <input
              id="add-description"
              type="text"
              className="field py-2.5"
              placeholder="e.g. UPI/DR/ZEPTO MARKETPLACE"
              value={description}
              onChange={(event) => setDescription(event.target.value)}
              maxLength={500}
            />
          </div>

          <div className="grid gap-4 sm:grid-cols-2">
            <div>
              <label htmlFor="add-merchant" className="field-label">
                Merchant <span className="font-semibold normal-case">(optional)</span>
              </label>
              <input
                id="add-merchant"
                type="text"
                className="field py-2.5"
                placeholder="Auto-detected if blank"
                value={merchant}
                onChange={(event) => setMerchant(event.target.value)}
                maxLength={160}
              />
            </div>
            <div>
              <label htmlFor="add-category" className="field-label">
                Category
              </label>
              <select
                id="add-category"
                className="field appearance-none py-2.5 pr-8"
                value={categoryId}
                onChange={(event) => setCategoryId(Number(event.target.value))}
              >
                {categories.map((category) => (
                  <option key={category.id} value={category.id}>
                    {category.name}
                  </option>
                ))}
              </select>
            </div>
          </div>

          <div className="flex items-start gap-2.5 rounded-2xl bg-ink/[0.035] px-4 py-3 text-xs leading-relaxed text-muted">
            <Info size={15} className="mt-0.5 shrink-0" />
            {effectiveType === "transfer"
              ? "This will be treated as a transfer and left out of spending."
              : effectiveType === "income"
                ? "This will be counted as income, not spending."
                : effectiveType === "refund"
                  ? "A credit in an expense category reduces spending in that category."
                  : "This will be counted as an expense in the selected category."}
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

        <div className="flex items-center justify-end gap-2 border-t border-line/70 px-6 py-4 sm:px-7">
          <button type="button" onClick={onClose} disabled={saving} className="btn-ghost">
            Cancel
          </button>
          <button type="submit" disabled={saving} className="btn-primary px-5 py-2.5 text-[13px]">
            {saving && <LoaderCircle size={15} className="animate-spin" />}
            {saving ? "Adding…" : "Add transaction"}
          </button>
        </div>
      </form>
    </Modal>
  );
}
