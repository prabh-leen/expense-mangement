import { useEffect, useMemo, useState } from "react";
import { ChevronRight, ReceiptText, Search } from "lucide-react";
import { api } from "../lib/api";
import { formatDate, formatINR } from "../lib/format";
import type { Transaction, TransactionList } from "../lib/types";
import { CategoryBadge } from "./CategoryBadge";
import { EmptyState, MerchantAvatar } from "./EmptyState";
import { Modal, ModalHeader } from "./Modal";

interface SplitPickerDialogProps {
  open: boolean;
  onClose: () => void;
  onPick: (transaction: Transaction) => void;
}

export function SplitPickerDialog({ open, onClose, onPick }: SplitPickerDialogProps) {
  const [transactions, setTransactions] = useState<Transaction[]>([]);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [search, setSearch] = useState("");

  useEffect(() => {
    if (!open) return;
    setSearch("");
    setError(null);
    setLoading(true);
    let cancelled = false;
    api
      .get<TransactionList>("/transactions?type=expense&limit=500")
      .then((data) => {
        if (!cancelled) {
          setTransactions(
            data.items.filter(
              (txn) => !txn.is_excluded && !txn.split && txn.direction === "debit",
            ),
          );
        }
      })
      .catch((err) => {
        if (!cancelled) {
          setError(err instanceof Error ? err.message : "Could not load your transactions.");
        }
      })
      .finally(() => {
        if (!cancelled) setLoading(false);
      });
    return () => {
      cancelled = true;
    };
  }, [open]);

  const filtered = useMemo(() => {
    const needle = search.trim().toLowerCase();
    if (!needle) return transactions;
    return transactions.filter(
      (txn) =>
        txn.merchant.toLowerCase().includes(needle) ||
        txn.description_clean.toLowerCase().includes(needle) ||
        txn.category.name.toLowerCase().includes(needle),
    );
  }, [transactions, search]);

  return (
    <Modal open={open} onClose={onClose} maxWidth="max-w-xl">
      <ModalHeader
        icon={<ReceiptText size={20} />}
        title="Choose a bill to split"
        subtitle="Pick an expense you've already paid for. Only unsplit expenses are shown."
        onClose={onClose}
      />

      <div className="px-6 pb-4 sm:px-7">
        <div className="relative">
          <Search
            size={17}
            className="pointer-events-none absolute top-1/2 left-4 -translate-y-1/2 text-muted"
          />
          <input
            type="search"
            className="field py-3 pr-4 pl-11"
            placeholder="Search by merchant or category…"
            value={search}
            onChange={(event) => setSearch(event.target.value)}
            aria-label="Search expenses"
          />
        </div>
      </div>

      <div className="scroll-thin min-h-[180px] flex-1 overflow-y-auto border-t border-line/70 px-3 py-3 sm:px-4">
        {loading && (
          <div className="space-y-2 px-2 py-1">
            {[0, 1, 2, 3].map((item) => (
              <div key={item} className="flex items-center gap-3 py-2">
                <div className="skeleton h-11 w-11 rounded-2xl" />
                <div className="flex-1 space-y-2">
                  <div className="skeleton h-3.5 w-36 rounded-full" />
                  <div className="skeleton h-3 w-24 rounded-full" />
                </div>
                <div className="skeleton h-4 w-20 rounded-full" />
              </div>
            ))}
          </div>
        )}

        {!loading && error && (
          <div className="mx-3 my-4 rounded-2xl border border-coral/20 bg-coral-soft px-4 py-3 text-sm font-semibold text-[#9f3d26]">
            {error}
          </div>
        )}

        {!loading && !error && transactions.length === 0 && (
          <EmptyState
            compact
            icon={<ReceiptText size={22} />}
            title="Nothing left to split"
            description="Every eligible expense is already split. Add an expense from the Transactions page if you need a new one."
          />
        )}

        {!loading && !error && transactions.length > 0 && filtered.length === 0 && (
          <EmptyState
            compact
            icon={<Search size={22} />}
            title="No matching expenses"
            description="Try a different merchant, category or keyword."
          />
        )}

        {!loading && !error && filtered.length > 0 && (
          <div className="space-y-1">
            {filtered.map((txn) => (
              <button
                key={txn.id}
                type="button"
                onClick={() => onPick(txn)}
                className="group flex w-full items-center gap-3 rounded-2xl px-3 py-3 text-left transition-colors hover:bg-canvas"
              >
                <MerchantAvatar name={txn.merchant} color={txn.category.color} size="sm" />
                <span className="min-w-0 flex-1">
                  <span className="flex flex-wrap items-center gap-x-2 gap-y-1">
                    <span className="truncate text-sm font-bold text-ink">{txn.merchant}</span>
                    <CategoryBadge name={txn.category.name} color={txn.category.color} />
                  </span>
                  <span className="mt-1 block text-xs font-semibold text-muted">
                    {formatDate(txn.date)} · {txn.account_name}
                  </span>
                </span>
                <span className="tnum shrink-0 text-sm font-extrabold text-ink">
                  {formatINR(txn.amount_paise)}
                </span>
                <ChevronRight
                  size={16}
                  className="shrink-0 text-muted/60 transition-transform group-hover:translate-x-0.5 group-hover:text-forest"
                />
              </button>
            ))}
          </div>
        )}
      </div>
    </Modal>
  );
}
